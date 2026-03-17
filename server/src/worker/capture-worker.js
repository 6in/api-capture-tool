// Capture Worker - Playwright child process
// Communicates with parent via stdio JSON-RPC (newline-delimited JSON)

import { chromium } from 'playwright';
import { createInterface } from 'readline';
import fs from 'fs';
import { dirname } from 'path';

let browser = null;
let context = null;
let page = null;
let capturing = false;
let sessionConfig = {};

// stdio JSON-RPC
const rl = createInterface({ input: process.stdin });

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function saveStorageStateToFile(filePath, state) {
  // Ensure auth directory exists so cross-scenario restore can work reliably.
  fs.mkdirSync(dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2));
}

rl.on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }

  try {
    if (msg.method === 'init') {
      await handleInit(msg.params);
    } else if (msg.method === 'start_capture') {
      capturing = true;
      send({ method: 'capturing' });
    } else if (msg.method === 'pause') {
      capturing = false;
      send({ method: 'paused' });
    } else if (msg.method === 'resume') {
      capturing = true;
      send({ method: 'resumed' });
    } else if (msg.method === 'navigate') {
      // ページ遷移
      if (page && msg.params?.url) {
        await page.goto(msg.params.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        send({ method: 'navigated', params: { url: page.url() }, id: msg.id });
      }
    } else if (msg.method === 'click') {
      // 要素クリック
      if (page && msg.params?.selector) {
        await page.click(msg.params.selector, { timeout: 5000 }).catch(() => {});
        send({ method: 'clicked', params: { selector: msg.params.selector }, id: msg.id });
      }
    } else if (msg.method === 'wait') {
      // 待機
      const ms = msg.params?.ms || 1000;
      await new Promise(r => setTimeout(r, ms));
      send({ method: 'waited', params: { ms }, id: msg.id });
    } else if (msg.method === 'save_auth') {
      // 認証状態（Cookie・localStorage等）をファイルに保存
      if (context && msg.params?.path) {
        const state = await context.storageState();
        saveStorageStateToFile(msg.params.path, state);
        send({ method: 'auth_saved', params: { path: msg.params.path }, id: msg.id });
      }
    } else if (msg.method === 'stop') {
      capturing = false;
      // save_auth フラグが立っていれば停止前に認証状態を保存
      if (sessionConfig.saveAuthPath && context) {
        try {
          const state = await context.storageState();
          saveStorageStateToFile(sessionConfig.saveAuthPath, state);
        } catch (err) {
          console.error('[CaptureWorker] Failed to save auth state:', err.message);
        }
      }
      await cleanup();
      process.exit(0);
    }
  } catch (err) {
    send({ method: 'error', params: { message: err.message } });
  }
});

async function handleInit(params) {
  sessionConfig = params;

  browser = await chromium.launch({
    headless: false,
    args: ['--no-sandbox'],
  });

  // 保存済み認証状態があれば復元
  const contextOptions = {
    viewport: { width: 1280, height: 800 },
    ignoreHTTPSErrors: true,
  };
  if (params.authStatePath && fs.existsSync(params.authStatePath)) {
    try {
      contextOptions.storageState = JSON.parse(fs.readFileSync(params.authStatePath, 'utf-8'));
    } catch {}
  }

  context = await browser.newContext(contextOptions);

  page = await context.newPage();

  // Intercept responses
  page.on('response', async (response) => {
    if (!capturing) return;

    const request = response.request();
    const url = request.url();
    const method = request.method();

    // Apply filters
    if (!shouldCapture(url, method, response)) return;

    try {
      const startTime = request.timing()?.startTime;
      let responseBody = null;
      let responseSizeBytes = 0;

      try {
        const bodyBuffer = await response.body();
        responseSizeBytes = bodyBuffer.length;

        // Check max body size
        const maxSize = sessionConfig.captureFilter?.max_body_size_bytes || 524288;
        if (responseSizeBytes <= maxSize) {
          responseBody = bodyBuffer.toString('utf-8');
          try { responseBody = JSON.parse(responseBody); } catch {}
        }
      } catch {}

      const parsedUrl = new URL(url);

      const callData = {
        method,
        url,
        urlPath: parsedUrl.pathname,
        queryParams: Object.fromEntries(parsedUrl.searchParams),
        requestHeaders: request.headers(),
        requestBody: null,
        responseStatus: response.status(),
        responseHeaders: response.headers(),
        responseBody,
        responseSizeBytes,
        durationMs: 0,
        pageUrl: page.url(),
      };

      // Try to get request body
      try {
        const postData = request.postData();
        if (postData) {
          try { callData.requestBody = JSON.parse(postData); } catch {
            callData.requestBody = postData;
          }
        }
      } catch {}

      send({ method: 'api_call', params: callData });
    } catch (err) {
      // Don't crash on individual call failures
    }
  });

  // Navigate to base URL
  if (params.baseUrl) {
    await page.goto(params.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  }

  send({ method: 'ready' });
}

function shouldCapture(url, method, response) {
  const filter = sessionConfig.captureFilter || {};

  // Skip data URIs and browser internals
  if (url.startsWith('data:') || url.startsWith('chrome:') || url.startsWith('about:')) return false;

  // Check exclude extensions
  const excludeExtPatterns = filter.exclude_path_patterns || [
    '.*\\.(js|css|png|jpg|jpeg|gif|svg|woff|woff2|ttf|ico)(\\?.*)?$'
  ];
  for (const pattern of excludeExtPatterns) {
    if (new RegExp(pattern, 'i').test(url)) return false;
  }

  // Check exclude paths
  const excludePaths = filter.exclude_paths || [];
  for (const p of excludePaths) {
    if (url.includes(p)) return false;
  }

  // Check content type
  const contentType = response.headers()['content-type'] || '';
  const includeTypes = filter.include_content_types || ['application/json', 'text/xml', 'application/xml'];

  // Also capture if no content-type but URL looks like API
  if (contentType) {
    const matches = includeTypes.some(t => contentType.includes(t));
    if (!matches) return false;
  } else {
    // If no content-type, only capture if it looks like an API path
    if (!url.includes('/api/') && !url.includes('/rest/') && !url.includes('/graphql')) return false;
  }

  return true;
}

async function cleanup() {
  try {
    if (browser) await browser.close();
  } catch {}
}

// Handle unexpected exits
process.on('SIGTERM', async () => { await cleanup(); process.exit(0); });
process.on('SIGINT', async () => { await cleanup(); process.exit(0); });
