# API Capture Tool - プロジェクトガイド

## 概要

社内/顧客Webサービスの API をリバースエンジニアリングし、ドキュメント化・新UI開発を支援するツール。
Playwrightによるブラウザキャプチャ、Gemini APIによるAI分析、Vue.jsダッシュボードを統合する。

## 技術スタック

- Backend: Node.js + Express + WebSocket (ws) — `server/` (port 3100)
- Frontend: Vue.js 3 (Composition API + script setup) — `frontend/` (port 3201)
- DB: PostgreSQL 16 (Docker Compose) — port 5433
- Browser Automation: Playwright (capture-worker.js 子プロセス)
- AI: Gemini API (gemini-2.5-flash) ※Phase 2
- IPC: stdio JSON-RPC (サーバー ↔ Playwrightワーカー間)

## 開発方針

- Phase 1（実装済み）: キャプチャ + リアルタイム表示 + DB保存 + ダッシュボード
- Phase 2: Gemini AI分析統合
- Phase 3: ドキュメント差分マージ、プロンプトテンプレートUI管理、マルチユーザー

## ドキュメント

- [docs/architecture.md](docs/architecture.md) — アーキテクチャ・ディレクトリ構成・コマンド体系
- [docs/requirements.md](docs/requirements.md) — システム要件定義（データモデル・機能要件・非機能要件）

## 起動手順

```bash
docker compose up -d              # PostgreSQL
cd server && npm run dev          # Backend (localhost:3100)
cd frontend && npm run dev        # Frontend (localhost:3201)
```

## コーディング規約

- ESM (import/export) を使用、CommonJS は不可
- Vue.js は `<script setup>` + Composition API
- DB クエリは `server/src/db.js` の pool を使用
- fire-and-forget な Promise には必ず `.catch()` を付ける
- Authorization ヘッダー等は `normalize.js` の `maskHeaders()` でマスク
