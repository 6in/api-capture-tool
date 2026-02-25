# API Capture Tool - プロジェクトガイド

## 概要

社内/顧客Webサービスの API をリバースエンジニアリングし、ドキュメント化・新UI開発を支援するツール。
Playwrightによるブラウザキャプチャ、Gemini APIによるAI分析、Vue.jsダッシュボードを統合する。

## 技術スタック

- Backend: Node.js + Express + WebSocket (ws)
- Frontend: Vue.js 3 (Composition API + script setup)
- DB: PostgreSQL 16 (Docker Compose)
- Browser Automation: Playwright
- AI: Gemini API (gemini-2.5-flash)
- IPC: stdio JSON-RPC (サーバー ↔ Playwrightワーカー間)

## アーキテクチャ

```
┌─────────────────────┐     WebSocket      ┌──────────────────────┐
│  管理ダッシュボード   │◄══════════════════►│   Backend (Express)  │
│  (Vue.js)           │     REST API        │  - セッション管理     │
│  localhost:3101     │◄──────────────────►│  - Playwright起動/停止 │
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

## プロセスモデル

- Playwrightはワーカープロセスとして起動し、メインサーバーとはstdio JSON-RPCで通信
- ワーカー状態遷移: spawning → ready → capturing → paused → stopped
- ワーカークラッシュ時: セッションを aborted にし、キャプチャ済みデータは保持
- 1プロジェクトにつき同時1セッションまで

## ストレージ戦略

- レスポンスボディはDBとは別ファイルで保存 (data/bodies/{session_id}/{call_id}.json)
- DBには参照パスとプレビュー（先頭1KB）のみ保持
- 最大ボディサイズ: プロジェクト設定で変更可能（デフォルト500KB）
- ヘッダーのAuthorizationはマスク保存

## 開発方針

- Phase 1（現在）: キャプチャ + リアルタイム表示 + DB保存 + ダッシュボード
- Phase 2: Gemini AI分析統合
- Phase 3: ドキュメント差分マージ、プロンプトテンプレートUI管理、マルチユーザー

## 詳細要件

requirements.md を参照
