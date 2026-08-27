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
| `BACKUP_KEEP` | `5` | バックアップの保持する世代数 |
| `DB_CONTAINER` | `api-capture-db` | PostgreSQL コンテナ名 |
| `SKIP_BACKUP` | — | `1` で `stop.sh` のバックアップをスキップ |

## バックアップ / リストア

DB とキャプチャ結果（`data/bodies`, `data/auth`）を1世代としてまとめてバックアップ・リストアする。

### レイアウト

`backups/YYYY-MM-DD-HHMMSS/` ディレクトリ1つが1世代:

| ファイル | 内容 |
|---|---|
| `db.dump` | `pg_dump -Fc` によるカスタム形式ダンプ（`api_capture` DB） |
| `data.tar.gz` | `data/bodies` + `data/auth` を gzip 圧縮した tar |
| `manifest.txt` | 生成日時・PostgreSQL バージョン・各ファイルサイズ・テーブル別行数 |

`db.dump` は `pg_dump -Fc` が内部で zlib 圧縮するため二重に gzip しない（`pg_restore --list` がその場で使えなくなるコストの方が大きいため）。`data.tar.gz` は生の JSON テキストで圧縮率が高いため gzip する。

### 自動バックアップ

`./stop.sh` は `docker compose down` の前に自動でバックアップを取る。バックアップに失敗してもシャットダウンは止めない（警告を出して続行する）。`SKIP_BACKUP=1 ./stop.sh` でスキップできる。

`./start.sh` を Ctrl+C で止めた場合も同じ経路を通る（`start.sh` が SIGINT / SIGTERM を受けて `stop.sh` を呼ぶ）。つまり `Ctrl+C` と `./stop.sh` は等価で、どちらでもバックアップが走る。

保持世代数はデフォルト5世代（`BACKUP_KEEP` で変更可）で、それを超えた古い世代は自動的に削除される。

### 手動バックアップ

```bash
./scripts/backup.sh
```

### リストア

```bash
./scripts/restore.sh [世代] [--yes]
```

**前提:** DB コンテナが起動していること。`pg_restore --clean` はテーブルを drop / create するため、バックエンド (:3100) が接続したままだと失敗したり中途半端な状態になる。**dev サーバは止めてから実行する。**

```bash
# 1. 起動中の ./start.sh を Ctrl+C で止める（このとき自動で1世代バックアップされる）
# 2. DB だけ起動する
docker compose up -d
# 3. リストアする（確認プロンプトに yes と入力）
./scripts/restore.sh
# 4. 開発を再開する
./start.sh
```

#### 世代の指定

| 指定 | 動作 |
|---|---|
| （引数なし） | 最新の世代を自動選択する |
| `2026-08-27-093719` | 世代を指定する。一覧は `ls -1 backups/` |
| `--yes` / `-y` | 確認プロンプトを省略する。付けない場合は `yes` と入力しないと実行されない |
| 存在しない世代名 | 利用可能な世代を一覧表示して終了する（何も変更しない） |

標準入力が TTY でない場合（スクリプトや CI から呼ぶ場合）は、プロンプトを出さずに中断する。`--yes` を明示すること。

#### 実行されること

1. `data/bodies` を `data/bodies.pre-restore-<タイムスタンプ>` にリネームして退避する（**削除しない**）。`data/auth` も同様
2. `data.tar.gz` を展開して `data/` を復元する
3. `pg_restore --clean --if-exists --no-owner` で DB を復元する
4. 復元後の実行数と `manifest.txt` に記録された行数を並べて表示する

結果が正しいことを確認したら、スクリプトが最後に表示する `rm -rf ...` で退避ディレクトリを削除する。結果がおかしければ、退避ディレクトリを元の名前に戻せばリストア前の状態に戻せる。

#### 戻す前に中身を確認する

```bash
# 生成日時・ファイルサイズ・テーブル別行数
cat backups/2026-08-27-093719/manifest.txt

# ダンプに入っているオブジェクトの目録（db.dump を gzip していないのでその場で読める）
docker exec -i api-capture-db pg_restore --list < backups/2026-08-27-093719/db.dump
```

⚠️ `backups/` にはキャプチャした `Authorization` ヘッダーや保存済みの認証状態を含むダンプが入る。`.gitignore` 済みだが、コミットや共有は絶対にしないこと。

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
