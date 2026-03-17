# API Capture Tool

既存 Web サービスの API をリバースエンジニアリングし、ドキュメント化・新 UI 開発を支援するツール。

Playwright でブラウザ操作中の API コールをリアルタイムキャプチャし、エンドポイントを自動集約・正規化。Vue.js ダッシュボードで可視化する。

## 主な機能

- **API キャプチャ** — Playwright ブラウザで対象サービスを操作しながら API コールを自動記録
- **エンドポイント集約** — `/api/projects/123` → `/api/projects/:id` のようにパスを正規化・集約
- **リアルタイム監視** — WebSocket でキャプチャ中のコールを即時表示
- **シナリオ管理** — 調査目的・前提条件・発見事項を構造化して記録
- **セキュリティ** — Authorization ヘッダー等を自動マスク保存

## 前提条件

- **Node.js** 20 以上
- **Docker** / **Docker Compose**
- **Playwright ブラウザ** (初回セットアップで自動インストール)

## セットアップ

### 1. リポジトリの準備

```bash
cd api-capture-tool
cp .env.example .env   # 必要に応じて編集
```

### 2. PostgreSQL 起動

```bash
docker compose up -d
```

コンテナ `api-capture-db` が起動し、`db/init.sql` でテーブルが自動作成される。

### 3. バックエンド

```bash
cd server
npm install
npx playwright install chromium   # 初回のみ
npm run dev                       # localhost:3100
```

### 4. フロントエンド

```bash
cd frontend
npm install
npm run dev                       # localhost:3201
```

### 5. ブラウザでアクセス

http://localhost:3201 を開くとダッシュボードが表示される。

## 使い方

### 基本フロー

1. **プロジェクト作成** — 調査対象の Web サービスを登録（名前・ベース URL）
2. **シナリオ作成** — 調査の目的・手順を定義
3. **キャプチャ開始** — Playwright ブラウザが起動、対象サービスが開く
4. **ブラウザ操作** — 手動で画面を操作すると API コールが自動キャプチャされる
5. **結果確認** — ダッシュボードでキャプチャされた API・エンドポイントを確認

### 画面構成

| 画面 | パス | 説明 |
|---|---|---|
| プロジェクト一覧 | `/` | プロジェクトの作成・管理 |
| プロジェクト詳細 | `/project/:id` | シナリオ一覧 + 発見済み API テーブル |
| シナリオ詳細 | `/scenario/:id` | シナリオ情報 + セッション開始 |
| キャプチャモニター | `/capture/:sessionId` | リアルタイムログ + コール詳細 |

## E2E テスト

ダミーの REST API アプリに対して、本体のフルフロー（プロジェクト作成 → シナリオ → キャプチャ → 検証）を自動実行する。

```bash
# PostgreSQL が起動済みであること
# サーバーを起動（別ターミナル）
cd server && npm run dev

# テスト実行
npm run test:e2e
```

## 環境変数

`.env` ファイルで設定:

| 変数 | デフォルト | 説明 |
|---|---|---|
| `DB_HOST` | `localhost` | PostgreSQL ホスト |
| `DB_PORT` | `5433` | PostgreSQL ポート |
| `DB_NAME` | `api_capture` | データベース名 |
| `DB_USER` | `capture` | DB ユーザー |
| `DB_PASSWORD` | `capture_dev` | DB パスワード |
| `GEMINI_API_KEY` | — | Gemini API キー (Phase 2) |

## ポート一覧

| サービス | ポート |
|---|---|
| Backend (Express + WebSocket) | 3100 |
| Frontend (Vite dev server) | 3201 |
| PostgreSQL | 5435 |
| ダミーテストアプリ (テスト時のみ) | 4000 |

## ドキュメント

- [アーキテクチャ](docs/architecture.md) — システム構成・技術スタック・ディレクトリ構成
- [要件定義](docs/requirements.md) — データモデル・機能要件・非機能要件

## 開発フェーズ

- **Phase 1 (実装済み)** — キャプチャ + リアルタイム表示 + DB 保存 + ダッシュボード
- **Phase 2** — Gemini AI 分析統合 + ドキュメント生成
- **Phase 3** — ドキュメント差分マージ、マルチユーザー対応

## ライセンス

Private
