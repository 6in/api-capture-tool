---
created: 2026-03-19T04:45:33.786Z
title: コール詳細のレスポンスボディ表示改善とダウンロード機能
area: ui
files:
  - frontend/src/views/CaptureMonitor.vue
  - server/src/worker-manager.js:220
---

## Problem

コール詳細画面のレスポンスボディプレビュー（`response_body_preview`）は1024文字で切り詰められてDBに保存されている（worker-manager.js:220）。大きなレスポンス（例: 290KB）の場合、プレビューが途中で切れるが、ユーザーにはそれが切れているのか全文なのか判別できない。また、フルボディはファイルとして保存されている（`response_body_path`）が、ダウンロードする手段がない。

## Solution

1. **プレビュー切り詰め表示**: プレビューデータが1024文字以上（切り詰め閾値）の場合、「プレビュー（1024文字で切り詰め）」のようなラベルを表示し、切れていることを明示する
2. **フルボディダウンロードボタン**: サーバー側にレスポンスボディファイルを返すAPIエンドポイント（例: `GET /sessions/:id/calls/:callId/response-body`）を追加し、フロントのコール詳細パネルに「レスポンスボディをダウンロード」ボタンを設置する
