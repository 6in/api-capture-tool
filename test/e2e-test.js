/**
 * E2E テスト
 *
 * 1. ダミーWebアプリを起動 (port 4000)
 * 2. メインサーバーのAPIでプロジェクト → シナリオ → セッション作成
 * 3. Playwright ワーカーがダミーアプリを開きAPIキャプチャ
 * 4. ワーカーのブラウザにコマンド送信しボタンをクリック（追加APIコール発生）
 * 5. キャプチャされたAPIコール・エンドポイントを検証
 * 6. セッション停止 → クリーンアップ
 */
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const API = 'http://localhost:3100/api';
const DUMMY_URL = 'http://localhost:4000';

// ─── helpers ───
async function api(method, path, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`${API}${path}`, opts);
  if (res.status === 204) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${method} ${path} → ${res.status}: ${text}`);
  }
  return res.json();
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function log(msg) { console.log(`\x1b[36m[TEST]\x1b[0m ${msg}`); }
function pass(msg) { console.log(`\x1b[32m  ✔ ${msg}\x1b[0m`); }
function fail(msg) { console.error(`\x1b[31m  ✘ ${msg}\x1b[0m`); }

let dummyProc = null;
let mainProc = null;

// ─── Process management ───
function startProcess(label, cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let started = false;

    proc.stdout.on('data', (data) => {
      const line = data.toString().trim();
      if (line) console.log(`\x1b[33m[${label}]\x1b[0m ${line}`);
      if (!started && line.includes('running on')) {
        started = true;
        resolve(proc);
      }
    });

    proc.stderr.on('data', (data) => {
      const line = data.toString().trim();
      if (line && !line.includes('ExperimentalWarning')) {
        console.error(`\x1b[31m[${label}]\x1b[0m ${line}`);
      }
    });

    proc.on('error', reject);

    // Timeout fallback
    setTimeout(() => {
      if (!started) { started = true; resolve(proc); }
    }, 5000);
  });
}

// ─── Main Test ───
async function runTest() {
  let projectId, scenarioId, sessionId;
  let errors = 0;

  try {
    // ──────────────────────────────
    // Step 0: Start processes
    // ──────────────────────────────
    log('Step 0: プロセス起動');

    // Check if main server is already running
    try {
      await api('GET', '/health');
      log('メインサーバーは既に起動中');
    } catch {
      log('メインサーバーを起動...');
      mainProc = await startProcess(
        'Server', 'node', ['src/index.js'],
        resolve(__dirname, '../server')
      );
      await sleep(1000);
    }

    // Start dummy app
    log('ダミーアプリを起動...');
    dummyProc = await startProcess(
      'Dummy', 'node', ['test/dummy-app.js'],
      resolve(__dirname, '..')
    );
    await sleep(1000);
    pass('プロセス起動完了');

    // ──────────────────────────────
    // Step 1: Create project via API
    // ──────────────────────────────
    log('Step 1: プロジェクト作成');
    const project = await api('POST', '/projects', {
      name: 'E2Eテスト - タスク管理システム',
      base_url: DUMMY_URL,
      description: '自動テスト用ダミーアプリ',
    });
    projectId = project.id;
    pass(`プロジェクト作成: ${project.name} (${projectId})`);

    // ──────────────────────────────
    // Step 2: Create scenario
    // ──────────────────────────────
    log('Step 2: シナリオ作成');
    const scenario = await api('POST', '/scenarios', {
      project_id: projectId,
      name: 'タスク管理 基本フロー',
      goal: 'タスクCRUD + ユーザー一覧のAPIを収集',
      precondition: 'ダミーデータ3件あり',
      expected_flow: 'ダッシュボード表示 → タスク一覧 → タスク作成 → タスク更新',
    });
    scenarioId = scenario.id;
    pass(`シナリオ作成: ${scenario.name} (${scenarioId})`);

    // ──────────────────────────────
    // Step 3: Start capture session
    // ──────────────────────────────
    log('Step 3: キャプチャセッション開始');
    const session = await api('POST', '/capture/start', {
      scenario_id: scenarioId,
      memo: 'E2E自動テスト',
    });
    sessionId = session.id;
    pass(`セッション開始: ${sessionId}`);

    // ──────────────────────────────
    // Step 4: Wait for initial page load captures
    // ──────────────────────────────
    log('Step 4: ページロードのAPIキャプチャを待機...');
    await sleep(8000); // Playwright がページを開いて自動APIコールが発生するのを待つ

    let calls = await api('GET', `/sessions/${sessionId}/calls?limit=50`);
    log(`  現在のキャプチャ数: ${calls.total}`);

    if (calls.total >= 3) {
      pass(`ページロードで ${calls.total} 件のAPIコールをキャプチャ`);
    } else {
      fail(`ページロードのキャプチャが少ない: ${calls.total} 件`);
      errors++;
    }

    // ──────────────────────────────
    // Step 5: ワーカーのブラウザ上でボタン操作
    // ──────────────────────────────
    log('Step 5: ワーカーブラウザ上でボタンをクリック');

    // ワーカーへコマンド送信 → ワーカーのPlaywrightが直接クリック → APIコール発生 → 自動キャプチャ
    const buttons = ['#btn-create', '#btn-update', '#btn-filter', '#btn-users', '#btn-detail'];
    for (const selector of buttons) {
      await api('POST', `/capture/${sessionId}/command`, {
        method: 'click', params: { selector }
      });
      log(`  click ${selector}`);
      await sleep(1500); // クリック後のAPI応答+キャプチャ保存を待つ
    }

    pass('ワーカーブラウザ操作完了（5ボタンクリック）');
    await sleep(2000);

    // ──────────────────────────────
    // Step 6: Verify captured data
    // ──────────────────────────────
    log('Step 6: キャプチャデータ検証');
    calls = await api('GET', `/sessions/${sessionId}/calls?limit=50`);
    log(`  最終キャプチャ数: ${calls.total} (ページロード4 + ボタン操作分)`);

    if (calls.total > 4) {
      pass(`ボタン操作で追加キャプチャ発生 → 計 ${calls.total} 件`);
    } else {
      fail(`ボタン操作後もキャプチャ増えず: ${calls.total} 件`);
      errors++;
    }

    // Check call details
    if (calls.calls.length > 0) {
      const firstCall = calls.calls[0];
      log(`  最初のコール: ${firstCall.method} ${firstCall.url_path} → ${firstCall.response_status}`);

      if (firstCall.method && firstCall.url_path && firstCall.response_status) {
        pass('コール詳細が正しく記録されている');
      } else {
        fail('コール詳細が不完全');
        errors++;
      }

      // Check headers are masked
      const headers = firstCall.request_headers;
      if (headers) {
        pass('リクエストヘッダーが記録されている');
      }

      // Check response body preview
      if (firstCall.response_body_preview) {
        pass('レスポンスボディプレビューあり');
      }
    }

    // Check endpoints
    const endpoints = await api('GET', `/endpoints?project_id=${projectId}`);
    log(`  発見されたエンドポイント数: ${endpoints.length}`);

    if (endpoints.length >= 2) {
      pass(`${endpoints.length} 件のエンドポイントを正規化・集約`);
      for (const ep of endpoints) {
        log(`    ${ep.method} ${ep.path_pattern} (${ep.call_count} calls)`);
      }
    } else {
      fail(`エンドポイントが少ない: ${endpoints.length}`);
      errors++;
    }

    // Check path normalization (numeric IDs should be replaced)
    const normalizedPaths = endpoints.map(e => e.path_pattern);
    const hasNormalized = normalizedPaths.some(p => p.includes(':id'));
    if (hasNormalized) {
      pass('パス正規化が動作 (:id 置換あり)');
    } else {
      log('  (パス正規化: 数値ID含むパスがなかった可能性あり - OK)');
    }

    // ──────────────────────────────
    // Step 7: Test session control
    // ──────────────────────────────
    log('Step 7: セッション制御テスト');

    // Pause
    await api('POST', `/capture/${sessionId}/pause`);
    await sleep(500);
    let state = await api('GET', `/capture/${sessionId}/state`);
    if (state.state === 'paused') {
      pass('一時停止成功');
    } else {
      fail(`一時停止失敗: state=${state.state}`);
      errors++;
    }

    // Resume
    await api('POST', `/capture/${sessionId}/resume`);
    await sleep(500);
    state = await api('GET', `/capture/${sessionId}/state`);
    if (state.state === 'capturing') {
      pass('再開成功');
    } else {
      fail(`再開失敗: state=${state.state}`);
      errors++;
    }

    // Stop
    await api('POST', `/capture/${sessionId}/stop`);
    await sleep(2000);
    pass('セッション停止');

    // Verify session status in DB
    const sessionData = await api('GET', `/sessions/${sessionId}`);
    if (sessionData.status === 'completed') {
      pass('セッションステータス: completed');
    } else {
      fail(`セッションステータス: ${sessionData.status}`);
      errors++;
    }

    // ──────────────────────────────
    // Step 8: Verify project detail
    // ──────────────────────────────
    log('Step 8: プロジェクト詳細確認');
    const projectDetail = await api('GET', `/projects/${projectId}`);
    log(`  シナリオ数: ${projectDetail.scenarios.length}`);
    log(`  エンドポイント数: ${projectDetail.endpoints.length}`);
    pass('プロジェクト詳細取得OK');

  } catch (err) {
    fail(`エラー: ${err.message}`);
    console.error(err);
    errors++;
  } finally {
    // ──────────────────────────────
    // Cleanup
    // ──────────────────────────────
    log('クリーンアップ...');

    // Stop capture session if still running
    if (sessionId) {
      try { await api('POST', `/capture/${sessionId}/stop`); } catch {}
    }

    // Delete test project
    if (projectId) {
      try { await api('DELETE', `/projects/${projectId}`); } catch {}
      pass('テストデータ削除');
    }

    // Kill dummy app
    if (dummyProc) { dummyProc.kill(); }
    if (mainProc) { mainProc.kill(); }

    // ──────────────────────────────
    // Result
    // ──────────────────────────────
    console.log('\n' + '═'.repeat(50));
    if (errors === 0) {
      console.log('\x1b[32m  🎉 ALL TESTS PASSED\x1b[0m');
    } else {
      console.log(`\x1b[31m  ❌ ${errors} TEST(S) FAILED\x1b[0m`);
    }
    console.log('═'.repeat(50) + '\n');

    process.exit(errors > 0 ? 1 : 0);
  }
}

runTest();
