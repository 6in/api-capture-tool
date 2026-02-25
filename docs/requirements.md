# API Capture Tool - システム要件定義（第3版）

## 1. システム概要

設計書のない社内/顧客Webサービスが提供するAPIをリバースエンジニアリングし、
ドキュメント化・新UI開発を支援するツール。

### 想定ユースケース

- 社内の使いづらいWebサービスのAPI調査 → 自作UIの開発
- 顧客システムのアセスメント（リプレース案件の初期調査）
- 設計書のないレガシーシステムの現行仕様把握
- マイグレーション計画の定量的根拠収集
- 並行稼働・テスト設計（キャプチャデータをテストケースの原型に）

---

## 2. データモデル

### 階層構造

```
Project（調査対象のWebサービス）
 └── Scenario（業務シナリオ: 何を調べたいか）
      └── Session（キャプチャ実行）
           └── CapturedCall（個々のAPIコール）

別軸:
 Endpoint（発見されたAPI、正規化・集約）
  └── EndpointParam（パラメータ定義）

AI:
 AiAnalysis（分析結果）
 AiSuggestion（提案）
 AiConfig（プロジェクト別AI設定）
 AiPromptTemplate（プロンプトテンプレート、バージョン管理）

ドキュメント:
 DocumentSnapshot（生成ドキュメントのバージョン履歴）
```

### 主要テーブル

#### projects
| カラム | 型 | 説明 |
|---|---|---|
| id | UUID PK | |
| name | VARCHAR(255) | 例: 設計情報管理システム |
| base_url | VARCHAR(1024) | https://internal.example.com |
| description | TEXT | |
| auth_config | JSONB | 認証方式(cookie/bearer/basic)、ログインURL等 |
| capture_filter | JSONB | キャプチャフィルタルール |
| path_normalize_rules | JSONB | パス正規化ルール |

#### scenarios
| カラム | 型 | 説明 |
|---|---|---|
| id | UUID PK | |
| project_id | UUID FK | |
| name | VARCHAR(255) | 例: プロジェクト新規登録フロー |
| goal | TEXT | 何を調べたいか |
| precondition | TEXT | 前提条件・テストデータ等 |
| expected_flow | TEXT | 想定される画面遷移 |
| status | VARCHAR(20) | draft/in_progress/completed |
| findings | TEXT | 調査で分かったこと |

#### sessions
| カラム | 型 | 説明 |
|---|---|---|
| id | UUID PK | |
| scenario_id | UUID FK | |
| status | VARCHAR(20) | active/paused/completed/aborted |
| memo | TEXT | このセッションの狙い |
| call_count | INT | |

#### captured_calls
| カラム | 型 | 説明 |
|---|---|---|
| id | UUID PK | |
| session_id | UUID FK | |
| endpoint_id | UUID FK | 正規化後に紐付け |
| method | VARCHAR(10) | |
| url_path | VARCHAR(2048) | |
| query_params | JSONB | |
| request_headers | JSONB | 重要ヘッダーのみ、Authはマスク |
| request_body | JSONB | |
| response_status | INT | |
| response_headers | JSONB | |
| response_body_path | VARCHAR(512) | ファイルパス |
| response_body_preview | JSONB | 先頭1KB |
| response_size_bytes | INT | |
| duration_ms | INT | |
| page_url | VARCHAR(2048) | キャプチャ時のブラウザURL |
| memo | VARCHAR(500) | 操作メモ |

#### endpoints
| カラム | 型 | 説明 |
|---|---|---|
| id | UUID PK | |
| project_id | UUID FK | |
| method | VARCHAR(10) | |
| path_pattern | VARCHAR(1024) | 正規化パス /api/projects/:id |
| description | TEXT | AI推論 or 手動記入 |
| category | VARCHAR(20) | list/detail/create/update/delete/auth/master/other |
| request_schema | JSONB | 推論されたJSONスキーマ |
| response_schema | JSONB | |
| call_count | INT | 総観測回数 |
| UNIQUE | | (project_id, method, path_pattern) |

#### endpoint_params
| カラム | 型 | 説明 |
|---|---|---|
| endpoint_id | UUID FK | |
| location | VARCHAR(10) | path/query/header/body |
| name | VARCHAR(255) | |
| type | VARCHAR(20) | string/number/boolean/object/array |
| required | BOOLEAN | 複数コールから推論 |
| example_values | JSONB | 観測された値のサンプル |

#### ai_analyses
| カラム | 型 | 説明 |
|---|---|---|
| target_type | VARCHAR(20) | endpoint/session/scenario/project |
| target_id | UUID | |
| analysis_type | VARCHAR(30) | classify/schema/summarize/suggest/dependency/generate_spec |
| prompt_snapshot | TEXT | 再現性のため |
| result | JSONB | |
| model | VARCHAR(50) | gemini-2.5-flash等 |
| status | VARCHAR(20) | pending/running/completed/failed/rejected |
| accepted | BOOLEAN | ユーザーが承認したか |

#### ai_suggestions
| カラム | 型 | 説明 |
|---|---|---|
| project_id | UUID FK | |
| type | VARCHAR(30) | next_scenario/missing_endpoint/ui_design/refactor |
| title | VARCHAR(255) | |
| content | TEXT | Markdown |
| priority | VARCHAR(10) | high/medium/low |
| status | VARCHAR(20) | pending/accepted/dismissed |

#### document_snapshots
| カラム | 型 | 説明 |
|---|---|---|
| project_id | UUID FK | |
| type | VARCHAR(20) | openapi/mapping/markdown |
| version | INT | |
| content | TEXT | |
| diff_from_prev | TEXT | |
| generated_by | VARCHAR(10) | ai/manual |
| locked_sections | JSONB | 手動編集済みセクション（AI上書き禁止） |

---

## 3. 機能要件

### FR-01: プロジェクト管理
- 調査対象のWebサービスをプロジェクトとして登録・管理
- base_url、認証方式、キャプチャフィルタ、パス正規化ルールの設定

### FR-02: シナリオ管理
- プロジェクト配下に調査シナリオを定義
- goal, precondition, expected_flow を事前記入
- ステータス管理（draft → in_progress → completed）
- findings（調査結果）を後から記入

### FR-03: キャプチャセッション
- ダッシュボードからセッション開始でPlaywrightブラウザ起動
- Playwrightはワーカープロセスとして起動、メインサーバーとはstdio JSON-RPCで通信
- 全APIコールをリアルタイムキャプチャ（フィルタ適用）
- ダッシュボードからメモ入力・セッション制御（pause/resume/stop）
- キャプチャ中のAPIコールをWebSocket経由でリアルタイム表示

### FR-03a: キャプチャフィルタ
- プロジェクト設定にフィルタルール定義
  - include: Content-Typeパターン（デフォルト: application/json, text/xml）
  - exclude_paths: 除外URLパターン
  - exclude_extensions: 除外拡張子（.js, .css, .png, .woff等）
  - max_body_size_bytes: 保存最大サイズ

### FR-04: エンドポイント集約
- キャプチャしたURLパスを正規化（/api/projects/123 → /api/projects/:id）
- 正規化ルール: UUID、数値IDをパターンマッチで:idに置換
- 同一エンドポイントの複数コールからスキーマ推論
- 手動での正規化ルール修正

### FR-05: AI分析（Phase 2）
- AI分析は全て非同期ジョブとして実行
- リアルタイム分類: APIコール発生時にgemini-2.5-flashで軽量分類（fire-and-forget）
  - CRUD種別、リソース推定、パス正規化
  - 失敗してもキャプチャに影響しない
- セッション完了時バッチ分析:
  - findings自動サマリ
  - リクエスト/レスポンスのスキーマ推論
  - エンドポイント間の依存関係分析
  - 未発見APIの推測・次の調査シナリオ提案
- プロジェクト横断の提案生成:
  - 未調査領域の指摘
  - 次に実施すべきシナリオの提案
  - 新UI設計のヒント
- 全分析結果にacceptedフラグ（承認/却下フロー）
- プロンプトテンプレートのバージョン管理（AiPromptTemplateテーブル）
- AI分析に送るデータにもマスク処理適用

### FR-06: ドキュメント生成（Phase 2）
- OpenAPI 3.0 YAML エクスポート
- 画面-APIマッピング表生成（Markdown）
- 生成ドキュメントのスナップショット管理（バージョン履歴）
- 手動編集した内容はロック（AI上書き防止）

### FR-07: フロントエンド性能
- キャプチャモニターは最新50件を表示、それ以前は仮想スクロール
- WebSocket経由のメッセージは100msでdebounce
- セッション完了後の全件表示はページネーション（50件/ページ）

---

## 4. 非機能要件

### NFR-01: デプロイ
- ローカルマシン上で完結（社内セキュリティ制約対応）

### NFR-02: データ永続化
- PostgreSQL 16（Docker Compose）
- jsonbカラムでキャプチャデータのクエリ対応

### NFR-03: 同時セッション
- 1プロジェクトにつき1セッションまで

### NFR-04: 外部通信
- Gemini APIへのHTTPS通信のみ

### NFR-05: 認証
- 初期リリースはシングルユーザー
- DB設計にはuser_idカラムを予約（NULLable）し将来のマルチユーザー化に備える

### NFR-06: プロセスモデル
- Express + WebSocketメインプロセス
- Capture Workerは子プロセス（1セッション1プロセス）
- AI Job Queueはin-process、PGテーブルベース

### NFR-07: データ保護
- レスポンスボディは別ファイル保存
- ヘッダーのAuthorizationはマスク保存
- AI分析送信時もマスク処理
- 顧客データ含有リスクに対応するサニタイズルール（プロジェクト設定）

### NFR-08: ストレージ戦略
- レスポンスボディ: data/bodies/{session_id}/{call_id}.json
- プロジェクト設定で最大ボディサイズ変更可能（デフォルト500KB）
- セッション単位でのアーカイブ（gzip）・パージ機能

### NFR-09: IPCバックプレッシャー制御
- ワーカーはメモリ内バッファ（最大100件）を持ちバッチ送信
- メモリ上限（50MB）超過時はレスポンスボディのみ切り捨て

---

## 5. 画面構成

### ダッシュボード画面一覧

1. **プロジェクト一覧** (/) - プロジェクトのCRUD
2. **プロジェクト詳細** (/project/:id) - シナリオ一覧 + 発見済みAPI一覧テーブル
3. **シナリオ詳細** (/scenario/:id) - シナリオ情報 + セッション開始 + セッション履歴 + Findings
4. **キャプチャモニター** (/capture/:sessionId) - リアルタイムログ + コール詳細 + メモ入力 + セッション制御

### UIテーマ
- ダークテーマ（背景: #0f1117, カード: #161b22, ボーダー: #30363d）
- HTTPメソッド別カラーバッジ（GET:緑, POST:青, PUT:黄, DELETE:赤, PATCH:紫）

---

## 6. Phase 1 スコープ（初期リリース）

以下を含む:
- プロジェクト/シナリオ/セッションのCRUD
- Playwrightキャプチャ + リアルタイム表示
- PostgreSQL永続化
- エンドポイント正規化・集約
- ダッシュボード4画面

以下はPhase 2送り:
- Gemini AI分析全般
- ドキュメント生成（OpenAPI YAML等）
- ドキュメント差分マージ
- プロンプトテンプレートUI管理
- ストレージアラート
- マルチユーザー対応

---

## 7. 起動手順

```bash
# PostgreSQL
docker compose up -d

# サーバー (localhost:3100)
cd server && npm install && npm run dev

# フロントエンド (localhost:3101)
cd frontend && npm install && npm run dev
```

---

## 8. 既知のリスクと対策

| リスク | 深刻度 | 対策 |
|---|---|---|
| Gemini APIレスポンス品質ばらつき | 中 | 承認フローで吸収、プロンプト改善で漸進的向上 |
| Playwrightバージョン依存 | 低 | package.jsonで固定 |
| レスポンスボディ別ファイルI/O | 低 | SSDローカル実行なら問題なし |
| 社内プロキシ/証明書 | 中 | 初期設定でCA証明書設定を組み込む |
