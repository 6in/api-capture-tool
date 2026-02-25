# API Capture Tool - アーキテクチャ

## システム構成図

```
┌─────────────────────┐     WebSocket      ┌──────────────────────┐
│  管理ダッシュボード   │◄══════════════════►│   Backend (Express)  │
│  (Vue.js)           │     REST API        │  - セッション管理     │
│  localhost:3201     │◄──────────────────►│  - Playwright起動/停止 │
│                     │                     │  - ログ永続化(PG)    │
└─────────────────────┘                     │  - AI分析ジョブ       │
                                            │  localhost:3100      │
                                            └──────────┬───────────┘
                                                       │ stdio JSON-RPC
                                                       ▼
                                            ┌──────────────────────┐
                                            │  Capture Worker       │
                                            │  (Playwright子プロセス) │
                                            │  - response傍受       │
                                            │  - フィルタリング       │
                                            └──────────────────────┘
```

## 技術スタック

| レイヤー | 技術 |
|---|---|
| Backend | Node.js + Express + WebSocket (ws) |
| Frontend | Vue.js 3 (Composition API + script setup) |
| DB | PostgreSQL 16 (Docker Compose) |
| Browser Automation | Playwright |
| AI | Gemini API (gemini-2.5-flash) ※Phase 2 |
| IPC | stdio JSON-RPC (サーバー ↔ Playwrightワーカー間) |

## プロセスモデル

- Playwright はワーカープロセスとして起動し、メインサーバーとは stdio JSON-RPC で通信
- ワーカー状態遷移: `spawning → ready → capturing → paused → stopped`
- ワーカークラッシュ時: セッションを `aborted` にし、キャプチャ済みデータは保持
- 1プロジェクトにつき同時1セッションまで

## ストレージ戦略

- レスポンスボディは DB とは別ファイルで保存 (`data/bodies/{session_id}/{call_id}.json`)
- DB には参照パスとプレビュー（先頭1KB）のみ保持
- 最大ボディサイズ: プロジェクト設定で変更可能（デフォルト500KB）
- ヘッダーの Authorization はマスク保存

## ディレクトリ構成

```
api-capture-tool/
├── CLAUDE.md                  # Claude Code 用プロジェクトガイド
├── README.md                  # セットアップ・使い方
├── docker-compose.yml         # PostgreSQL 16
├── package.json               # ルート (E2Eテスト用)
├── .env                       # 環境変数 (git管理外)
│
├── docs/
│   ├── architecture.md        # 本ファイル
│   └── requirements.md        # システム要件定義
│
├── db/
│   └── init.sql               # DDL (テーブル・インデックス定義)
│
├── server/                    # バックエンド
│   ├── package.json
│   └── src/
│       ├── index.js           # Express + WebSocket サーバー
│       ├── db.js              # PostgreSQL コネクションプール
│       ├── normalize.js       # URL正規化 + ヘッダーマスク
│       ├── worker-manager.js  # ワーカー管理 (起動/停止/コマンド中継)
│       ├── routes/
│       │   ├── projects.js    # プロジェクト CRUD
│       │   ├── scenarios.js   # シナリオ CRUD
│       │   ├── sessions.js    # セッション + キャプチャコール
│       │   ├── endpoints.js   # エンドポイント集約
│       │   └── capture.js     # キャプチャ制御 (start/stop/pause/resume/command)
│       └── worker/
│           └── capture-worker.js  # Playwright 子プロセス
│
├── frontend/                  # Vue.js ダッシュボード
│   ├── package.json
│   ├── vite.config.js
│   ├── index.html
│   └── src/
│       ├── main.js
│       ├── router.js
│       ├── App.vue
│       ├── composables/
│       │   ├── useApi.js      # REST API クライアント
│       │   └── useWebSocket.js # WebSocket (自動再接続)
│       └── views/
│           ├── ProjectList.vue     # プロジェクト一覧
│           ├── ProjectDetail.vue   # プロジェクト詳細 + シナリオ + API一覧
│           ├── ScenarioDetail.vue  # シナリオ詳細 + セッション管理
│           └── CaptureMonitor.vue  # リアルタイムキャプチャ監視
│
├── test/
│   ├── dummy-app.js           # テスト用タスク管理 REST API
│   └── e2e-test.js            # E2Eテスト (本体APIフロー経由)
│
└── data/
    └── bodies/                # レスポンスボディ保存 (git管理外)
```

## ワーカーコマンド体系

worker-manager.js ⇔ capture-worker.js 間の JSON-RPC コマンド:

| コマンド | 方向 | 説明 |
|---|---|---|
| `start` | server → worker | キャプチャ開始 (base_url, filter設定) |
| `stop` | server → worker | キャプチャ停止 + ブラウザ終了 |
| `pause` | server → worker | キャプチャ一時停止 |
| `resume` | server → worker | キャプチャ再開 |
| `navigate` | server → worker | 指定URLへ遷移 |
| `click` | server → worker | CSSセレクタで要素クリック |
| `wait` | server → worker | 指定ミリ秒待機 |
| `ready` | worker → server | ワーカー起動完了 |
| `api_call` | worker → server | APIコールキャプチャ通知 |
| `state_changed` | worker → server | 状態変更通知 |
| `error` | worker → server | エラー通知 |

## 開発フェーズ

- **Phase 1（実装済み）**: キャプチャ + リアルタイム表示 + DB保存 + ダッシュボード
- **Phase 2**: Gemini AI分析統合 + ドキュメント生成
- **Phase 3**: ドキュメント差分マージ、プロンプトテンプレートUI管理、マルチユーザー

## UIテーマ

- ダークテーマ（背景: `#0f1117`, カード: `#161b22`, ボーダー: `#30363d`）
- HTTPメソッド別カラーバッジ（GET:緑, POST:青, PUT:黄, DELETE:赤, PATCH:紫）
