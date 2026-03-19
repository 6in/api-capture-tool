# External Integrations

**Analysis Date:** 2026-03-19

## APIs & External Services

**Gemini AI (Phase 2 - Planned):**
- Service: Google Gemini API
  - SDK/Client: Not yet integrated (Phase 2 planned)
  - Auth: `GEMINI_API_KEY` environment variable
  - Model: `gemini-2.5-flash` (specified in schema `db/init.sql`)
  - Intended use: API analysis, documentation generation, schema inference
  - Database table prepared: `ai_analyses`, `ai_suggestions` (empty, awaiting implementation)

**Target Web Service APIs (Captured):**
- Captured via Playwright browser automation
  - No client SDK required (HTTP interception)
  - Filters: JSON, XML content types by default
  - Maximum response body size: 524KB (configurable per project)

## Data Storage

**Databases:**
- **PostgreSQL 16-alpine**
  - Connection: TCP via `server/src/db.js`
  - Connection string: host/port/database/user/password from environment
  - ORM/Client: `pg` package (native PostgreSQL client with pooling)
  - Pool configuration: max 20 connections
  - Port: 5435 (Docker mapped, container internal: 5432)
  - Database name: `api_capture`
  - Username: `capture` (default)

**File Storage:**
- **Local filesystem only**
  - Auth state snapshots: `data/` directory
  - Path pattern: `data/auth/<scenario-id>/storage-state.json`
  - Created/restored by Playwright context: `server/src/worker/capture-worker.js` lines 22-25, 62-66, 100-103
  - Format: JSON (Playwright StorageState interface)
  - No cloud storage integration

**Response Body Storage:**
- Large responses (>524KB): Not stored in database, only size recorded
- Small responses: Stored in `captured_calls.response_body_preview` (JSONB)
- Full response bodies: Stored in separate files (path in `response_body_path` column)

**Caching:**
- None currently implemented

## Authentication & Identity

**Auth Provider:**
- Custom - No external auth provider (e.g., OAuth, SAML)
- Approach: Browser-based authentication capture
  - Cookies and localStorage captured via Playwright `context.storageState()`
  - Stored in `data/auth/` for cross-scenario reuse
  - Restored on new sessions if `save_auth` flag enabled (`db/init.sql` line 38, `scenarios.save_auth`)
  - Authorization headers masked during capture (`server/src/normalize.js`)

**Target Service Auth:**
- Captured during browser automation
- No programmatic login (user manually authenticates in Playwright browser)
- HTTP Authorization header masked before storage (`normalize.js` → `maskHeaders()`)

## Monitoring & Observability

**Error Tracking:**
- None (no Sentry, Rollbar, or similar)
- Console logging only: `console.error()` for server errors (`server/src/index.js`)
- Worker errors logged via JSON-RPC: `{ method: 'error', params: { message } }`

**Logs:**
- **Server:** Console output (stdout) via Express middleware
  - Unhandled rejections: Logged to console (`process.on('unhandledRejection')`)
  - Route errors: Caught by Express error handler, logged and returned as JSON
- **Capture Worker:** Logs sent as JSON messages via stdio to parent process
- **Frontend:** Browser console only

## CI/CD & Deployment

**Hosting:**
- Not deployed (development-only currently)
- Designed for local/internal deployment (Docker Compose)

**CI Pipeline:**
- E2E test available: `npm run test:e2e` (root package.json)
  - Test file: `test/e2e-test.js`
  - Requires: PostgreSQL running, server on port 3100
  - Dummy test API spawned on port 4000 during test

**Container Orchestration:**
- Docker Compose (single `docker-compose.yml`)
- Services: PostgreSQL only
- Express + Vue not containerized (run locally via Node)

## Environment Configuration

**Required env vars:**
- `DB_HOST` - PostgreSQL hostname (default: `localhost`)
- `DB_PORT` - PostgreSQL port (default: `5435`)
- `DB_NAME` - Database name (default: `api_capture`)
- `DB_USER` - Database user (default: `capture`)
- `DB_PASSWORD` - Database password (default: `capture_dev`)
- `PORT` - Express server port (default: `3100`)
- `GEMINI_API_KEY` - Gemini API key (Phase 2, currently unused)

**Secrets location:**
- `.env` file (gitignored, not committed)
- Example template: `.env.example`
- Loaded via `dotenv` package

**Note:** No secrets currently exposed in codebase (Authorization header masked in `server/src/normalize.js`)

## Webhooks & Callbacks

**Incoming:**
- None

**Outgoing:**
- None (Gemini calls planned for Phase 2, not yet implemented)

## Real-Time Communication

**WebSocket Events:**
- Path: `/ws` on Express server (port 3100)
- Server: `ws` library (WebSocketServer)
- Usage: Broadcast API capture events from worker to connected dashboard clients
- Broadcast function: `setWsBroadcast()` in `server/src/worker-manager.js`
- Message format: JSON (method-based RPC)

**Capture Worker IPC:**
- Stdio JSON-RPC (newline-delimited JSON)
- Parent ↔ Child process communication (server ↔ Playwright worker)
- Messages: `init`, `start_capture`, `pause`, `resume`, `navigate`, `click`, `wait`, `save_auth`, `stop`
- Worker response: `api_call`, `capturing`, `paused`, `ready`, `error`, etc.

---

*Integration audit: 2026-03-19*
