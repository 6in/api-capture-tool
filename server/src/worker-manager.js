import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { randomUUID } from 'crypto';
import pool from './db.js';
import { normalizePath, maskHeaders, maskBody } from './normalize.js';
import fs from 'fs/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = resolve(__dirname, 'worker/capture-worker.js');

// Active workers: sessionId → { process, state, buffer }
const workers = new Map();

// WebSocket broadcast function (set by index.js)
let wsBroadcast = () => {};
export function setWsBroadcast(fn) { wsBroadcast = fn; }

export function getWorkerState(sessionId) {
  const w = workers.get(sessionId);
  return w ? w.state : null;
}

export function getActiveSessionForProject(projectId) {
  for (const [sessionId, w] of workers) {
    if (w.projectId === projectId && ['spawning', 'ready', 'capturing'].includes(w.state)) {
      return sessionId;
    }
  }
  return null;
}

export async function startSession(scenarioId, memo) {
  // Get scenario and project
  const scenarioResult = await pool.query('SELECT * FROM scenarios WHERE id = $1', [scenarioId]);
  if (!scenarioResult.rows.length) throw new Error('Scenario not found');
  const scenario = scenarioResult.rows[0];

  const projectResult = await pool.query('SELECT * FROM projects WHERE id = $1', [scenario.project_id]);
  const project = projectResult.rows[0];

  // Check no active session for this project
  const existing = getActiveSessionForProject(project.id);
  if (existing) throw new Error('Project already has an active session');

  // Create session record
  const sessionResult = await pool.query(
    'INSERT INTO sessions (scenario_id, status, memo) VALUES ($1, $2, $3) RETURNING *',
    [scenarioId, 'active', memo || '']
  );
  const session = sessionResult.rows[0];

  // Update scenario status
  await pool.query("UPDATE scenarios SET status = 'in_progress', updated_at = NOW() WHERE id = $1", [scenarioId]);

  // Ensure body storage dir
  const bodyDir = resolve(__dirname, `../../data/bodies/${session.id}`);
  await fs.mkdir(bodyDir, { recursive: true });

  // Spawn worker
  const worker = spawn('node', [WORKER_PATH], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, NODE_OPTIONS: '' },
  });

  const workerInfo = {
    process: worker,
    state: 'spawning',
    projectId: project.id,
    project,
    session,
    buffer: '',
  };
  workers.set(session.id, workerInfo);

  wsBroadcast({ type: 'session:state', sessionId: session.id, state: 'spawning' });

  // Handle stdout (JSON-RPC messages)
  worker.stdout.on('data', (data) => {
    workerInfo.buffer += data.toString();
    let newlineIdx;
    while ((newlineIdx = workerInfo.buffer.indexOf('\n')) !== -1) {
      const line = workerInfo.buffer.substring(0, newlineIdx).trim();
      workerInfo.buffer = workerInfo.buffer.substring(newlineIdx + 1);
      if (line) handleWorkerMessage(session.id, line);
    }
  });

  worker.stderr.on('data', (data) => {
    console.error(`[Worker ${session.id}] stderr:`, data.toString());
  });

  worker.on('exit', (code) => {
    const w = workers.get(session.id);
    if (w && w.state !== 'stopped') {
      w.state = 'stopped';
      pool.query("UPDATE sessions SET status = 'aborted', ended_at = NOW() WHERE id = $1", [session.id])
        .catch(err => console.error('[WorkerManager] Failed to update aborted session:', err.message));
      wsBroadcast({ type: 'session:state', sessionId: session.id, state: 'aborted' });
    }
    workers.delete(session.id);
  });

  // Auth state file path (per project)
  const authStatePath = resolve(__dirname, `../../data/auth/${project.id}.json`);
  const saveAuthPath = scenario.save_auth ? authStatePath : null;

  if (saveAuthPath) {
    await fs.mkdir(dirname(saveAuthPath), { recursive: true });
  }

  // Send init command
  sendToWorker(session.id, {
    method: 'init',
    params: {
      sessionId: session.id,
      baseUrl: project.base_url,
      captureFilter: project.capture_filter,
      authStatePath,        // 復元用: 保存済みなら読み込む
      saveAuthPath,         // 保存用: save_auth=true なら停止時に保存
    },
  });

  return session;
}

export function sendWorkerCommand(sessionId, msg) {
  sendToWorker(sessionId, msg);
}

function sendToWorker(sessionId, msg) {
  const w = workers.get(sessionId);
  if (!w) return;
  const json = JSON.stringify({ ...msg, id: randomUUID() });
  w.process.stdin.write(json + '\n');
}

async function handleWorkerMessage(sessionId, line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }

  const w = workers.get(sessionId);
  if (!w) return;

  if (msg.method === 'ready') {
    w.state = 'ready';
    wsBroadcast({ type: 'session:state', sessionId, state: 'ready' });
    // Auto-start capturing
    sendToWorker(sessionId, { method: 'start_capture' });
  } else if (msg.method === 'capturing') {
    w.state = 'capturing';
    wsBroadcast({ type: 'session:state', sessionId, state: 'capturing' });
  } else if (msg.method === 'api_call') {
    await handleApiCall(sessionId, msg.params).catch(err =>
      console.error('[WorkerManager] handleApiCall error:', err.message)
    );
  } else if (msg.method === 'paused') {
    w.state = 'paused';
    wsBroadcast({ type: 'session:state', sessionId, state: 'paused' });
  } else if (msg.method === 'resumed') {
    w.state = 'capturing';
    wsBroadcast({ type: 'session:state', sessionId, state: 'capturing' });
  }
}

async function handleApiCall(sessionId, call) {
  const w = workers.get(sessionId);
  if (!w) return;

  const project = w.project;
  const maskedReqHeaders = maskHeaders(call.requestHeaders);
  const maskedResHeaders = maskHeaders(call.responseHeaders);

  // Normalize path for endpoint matching
  const urlPath = call.urlPath || new URL(call.url, project.base_url).pathname;
  const normalizedPath = normalizePath(urlPath, project.path_normalize_rules);

  // Find or create endpoint
  let endpoint;
  const epResult = await pool.query(
    'SELECT * FROM endpoints WHERE project_id = $1 AND method = $2 AND path_pattern = $3',
    [project.id, call.method, normalizedPath]
  );

  if (epResult.rows.length) {
    endpoint = epResult.rows[0];
    await pool.query(
      'UPDATE endpoints SET call_count = call_count + 1, last_seen = NOW() WHERE id = $1',
      [endpoint.id]
    );
  } else {
    const newEp = await pool.query(
      `INSERT INTO endpoints (project_id, method, path_pattern, call_count)
       VALUES ($1, $2, $3, 1) RETURNING *`,
      [project.id, call.method, normalizedPath]
    );
    endpoint = newEp.rows[0];
  }

  // Save response body to file
  let bodyPath = null;
  let bodyPreview = null;
  const bodyDir = resolve(__dirname, `../../data/bodies/${sessionId}`);

  if (call.responseBody) {
    const callId = randomUUID();
    bodyPath = `data/bodies/${sessionId}/${callId}.json`;
    const absPath = resolve(__dirname, `../../${bodyPath}`);
    const bodyStr = typeof call.responseBody === 'string'
      ? call.responseBody
      : JSON.stringify(call.responseBody);

    await fs.writeFile(absPath, bodyStr);

    // Preview: first 1KB
    try {
      const parsed = typeof call.responseBody === 'string'
        ? JSON.parse(call.responseBody)
        : call.responseBody;
      const preview = JSON.stringify(parsed).substring(0, 1024);
      bodyPreview = JSON.parse(preview + (preview.length >= 1024 ? '' : ''));
    } catch {
      bodyPreview = bodyStr.substring(0, 1024);
    }
  }

  // Save captured call
  const result = await pool.query(
    `INSERT INTO captured_calls
     (session_id, endpoint_id, method, url_path, query_params, request_headers,
      request_body, response_status, response_headers, response_body_path,
      response_body_preview, response_size_bytes, duration_ms, page_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [
      sessionId, endpoint.id, call.method, urlPath,
      JSON.stringify(maskBody(call.queryParams || {})), JSON.stringify(maskedReqHeaders),
      call.requestBody ? JSON.stringify(maskBody(call.requestBody)) : null,
      call.responseStatus, JSON.stringify(maskedResHeaders),
      bodyPath, bodyPreview ? JSON.stringify(bodyPreview) : null,
      call.responseSizeBytes || 0, call.durationMs || 0, call.pageUrl || '',
    ]
  );

  // Update session call count
  await pool.query(
    'UPDATE sessions SET call_count = call_count + 1 WHERE id = $1',
    [sessionId]
  );

  // Broadcast to dashboard
  const savedCall = result.rows[0];
  wsBroadcast({
    type: 'call:new',
    sessionId,
    call: {
      ...savedCall,
      endpointPattern: normalizedPath,
    },
  });
}

export function pauseSession(sessionId) {
  sendToWorker(sessionId, { method: 'pause' });
}

export function resumeSession(sessionId) {
  sendToWorker(sessionId, { method: 'resume' });
}

export async function stopSession(sessionId) {
  const w = workers.get(sessionId);
  if (!w) return;

  sendToWorker(sessionId, { method: 'stop' });
  w.state = 'stopped';

  await pool.query(
    "UPDATE sessions SET status = 'completed', ended_at = NOW() WHERE id = $1",
    [sessionId]
  );

  wsBroadcast({ type: 'session:state', sessionId, state: 'completed' });

  // Kill process after grace period
  setTimeout(() => {
    if (w.process && !w.process.killed) {
      w.process.kill();
    }
    workers.delete(sessionId);
  }, 3000);
}
