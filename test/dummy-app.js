/**
 * ダミーWebアプリ - キャプチャテスト用
 *
 * シンプルなタスク管理REST API + HTML画面
 * ページを開くだけで自動的にAPIコールが発生する
 */
import express from 'express';

const app = express();
app.use(express.json());

// --- In-memory data ---
const tasks = [
  { id: 1, title: 'デザイン確認', status: 'done', assignee: '田中' },
  { id: 2, title: 'API設計', status: 'in_progress', assignee: '佐藤' },
  { id: 3, title: 'テスト作成', status: 'todo', assignee: '鈴木' },
];
const users = [
  { id: 1, name: '田中', role: 'designer' },
  { id: 2, name: '佐藤', role: 'engineer' },
  { id: 3, name: '鈴木', role: 'qa' },
];
let nextId = 4;

// --- REST API ---

// Tasks CRUD
app.get('/api/tasks', (req, res) => {
  const { status } = req.query;
  let result = tasks;
  if (status) result = tasks.filter(t => t.status === status);
  res.json({ tasks: result, total: result.length });
});

app.get('/api/tasks/:id', (req, res) => {
  const task = tasks.find(t => t.id === parseInt(req.params.id));
  if (!task) return res.status(404).json({ error: 'Not found' });
  res.json(task);
});

app.post('/api/tasks', (req, res) => {
  const task = { id: nextId++, ...req.body, status: req.body.status || 'todo' };
  tasks.push(task);
  res.status(201).json(task);
});

app.put('/api/tasks/:id', (req, res) => {
  const task = tasks.find(t => t.id === parseInt(req.params.id));
  if (!task) return res.status(404).json({ error: 'Not found' });
  Object.assign(task, req.body);
  res.json(task);
});

app.delete('/api/tasks/:id', (req, res) => {
  const idx = tasks.findIndex(t => t.id === parseInt(req.params.id));
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  tasks.splice(idx, 1);
  res.status(204).end();
});

// Users
app.get('/api/users', (req, res) => {
  res.json({ users, total: users.length });
});

app.get('/api/users/:id', (req, res) => {
  const user = users.find(u => u.id === parseInt(req.params.id));
  if (!user) return res.status(404).json({ error: 'Not found' });
  res.json(user);
});

// Dashboard summary
app.get('/api/dashboard/summary', (req, res) => {
  res.json({
    totalTasks: tasks.length,
    byStatus: {
      todo: tasks.filter(t => t.status === 'todo').length,
      in_progress: tasks.filter(t => t.status === 'in_progress').length,
      done: tasks.filter(t => t.status === 'done').length,
    },
    totalUsers: users.length,
  });
});

// --- HTML Frontend ---
// ページロード時に自動でAPIコールを実行し、ボタン操作でCRUDも行う
app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.send(`<!DOCTYPE html>
<html lang="ja">
<head><meta charset="UTF-8"><title>タスク管理 (Dummy)</title>
<style>
  body { font-family: sans-serif; max-width: 800px; margin: 40px auto; background: #f5f5f5; }
  .card { background: #fff; padding: 16px; margin: 12px 0; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
  button { padding: 8px 16px; margin: 4px; cursor: pointer; border: 1px solid #ccc; border-radius: 4px; }
  button.primary { background: #4CAF50; color: #fff; border-color: #4CAF50; }
  #log { background: #222; color: #0f0; padding: 12px; border-radius: 4px; font-family: monospace; font-size: 12px; max-height: 200px; overflow-y: auto; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 8px; text-align: left; border-bottom: 1px solid #eee; }
  h1 { color: #333; }
  .status { padding: 2px 8px; border-radius: 12px; font-size: 12px; color: #fff; }
  .status-todo { background: #999; }
  .status-in_progress { background: #2196F3; }
  .status-done { background: #4CAF50; }
</style>
</head>
<body>
  <h1>📋 タスク管理システム</h1>

  <div class="card">
    <h3>ダッシュボード</h3>
    <div id="summary">読み込み中...</div>
  </div>

  <div class="card">
    <h3>タスク一覧</h3>
    <table><thead><tr><th>ID</th><th>タイトル</th><th>ステータス</th><th>担当者</th></tr></thead>
    <tbody id="task-list"></tbody></table>
  </div>

  <div class="card">
    <h3>操作</h3>
    <button class="primary" id="btn-create">新規タスク作成</button>
    <button id="btn-update">タスク#2を更新</button>
    <button id="btn-filter">完了タスクを絞り込み</button>
    <button id="btn-users">ユーザー一覧取得</button>
    <button id="btn-detail">タスク#1詳細</button>
  </div>

  <div class="card">
    <h3>APIログ</h3>
    <div id="log"></div>
  </div>

  <script>
    const log = document.getElementById('log');
    function addLog(msg) {
      log.textContent += new Date().toLocaleTimeString() + ' ' + msg + '\\n';
      log.scrollTop = log.scrollHeight;
    }

    async function api(method, path, body) {
      addLog(method + ' ' + path);
      const opts = { method, headers: { 'Content-Type': 'application/json' } };
      if (body) opts.body = JSON.stringify(body);
      const res = await fetch(path, opts);
      if (res.status === 204) return null;
      return res.json();
    }

    // --- ページロード時に自動実行 ---
    async function init() {
      // 1. ダッシュボード取得
      const summary = await api('GET', '/api/dashboard/summary');
      document.getElementById('summary').innerHTML =
        '全タスク: ' + summary.totalTasks +
        ' (Todo: ' + summary.byStatus.todo +
        ', 進行中: ' + summary.byStatus.in_progress +
        ', 完了: ' + summary.byStatus.done + ')' +
        ' / ユーザー: ' + summary.totalUsers;

      // 2. タスク一覧取得
      const data = await api('GET', '/api/tasks');
      renderTasks(data.tasks);

      // 3. 自動でもう少しAPIを呼ぶ（テスト用）
      await api('GET', '/api/users');
      await api('GET', '/api/tasks/1');
    }

    function renderTasks(tasks) {
      document.getElementById('task-list').innerHTML = tasks.map(t =>
        '<tr><td>' + t.id + '</td><td>' + t.title + '</td>' +
        '<td><span class="status status-' + t.status + '">' + t.status + '</span></td>' +
        '<td>' + (t.assignee || '-') + '</td></tr>'
      ).join('');
    }

    // --- ボタン操作 ---
    document.getElementById('btn-create').addEventListener('click', async () => {
      const task = await api('POST', '/api/tasks', { title: '新しいタスク', assignee: '田中' });
      addLog('Created: ' + JSON.stringify(task));
      const data = await api('GET', '/api/tasks');
      renderTasks(data.tasks);
    });

    document.getElementById('btn-update').addEventListener('click', async () => {
      const task = await api('PUT', '/api/tasks/2', { status: 'done' });
      addLog('Updated: ' + JSON.stringify(task));
      const data = await api('GET', '/api/tasks');
      renderTasks(data.tasks);
    });

    document.getElementById('btn-filter').addEventListener('click', async () => {
      const data = await api('GET', '/api/tasks?status=done');
      renderTasks(data.tasks);
    });

    document.getElementById('btn-users').addEventListener('click', async () => {
      const data = await api('GET', '/api/users');
      addLog('Users: ' + data.users.map(u => u.name).join(', '));
    });

    document.getElementById('btn-detail').addEventListener('click', async () => {
      const task = await api('GET', '/api/tasks/1');
      addLog('Detail: ' + JSON.stringify(task));
    });

    init();
  </script>
</body>
</html>`);
});

const PORT = process.env.DUMMY_PORT || 4000;
const server = app.listen(PORT, () => {
  console.log(`Dummy app running on http://localhost:${PORT}`);
});

export default server;
