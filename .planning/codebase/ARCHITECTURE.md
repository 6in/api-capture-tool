# Architecture

**Analysis Date:** 2026-03-19

## Pattern Overview

**Overall:** Layered Multi-Process Architecture with Real-time Pub-Sub

The system uses a three-tier architecture:
1. **Frontend (Vue.js)** — Client-side dashboard with WebSocket real-time updates
2. **Backend (Express)** — REST API server managing projects, scenarios, and sessions
3. **Capture Worker (Playwright)** — Isolated child process for browser automation via stdio JSON-RPC

**Key Characteristics:**
- Decoupled process model: Worker runs independently, communicates via newline-delimited JSON on stdio
- Real-time push: WebSocket broadcast from backend to all connected dashboards
- Fire-and-forget async: Promise chains use `.catch()` for non-critical operations
- File-based response storage: Response bodies saved to `data/bodies/{sessionId}/{callId}.json` to avoid DB bloat
- Stateful session management: One active session per project at a time

## Layers

**Frontend (Vue.js 3):**
- Purpose: Provide real-time capture monitoring dashboard and project management UI
- Location: `frontend/src/`
- Contains: Vue components (views), composables (API client, WebSocket), router config
- Depends on: REST API (`/api/*`), WebSocket (`/ws`)
- Used by: Web browser on port 3201

**Backend HTTP/WebSocket Server (Express):**
- Purpose: Handle REST CRUD operations, WebSocket pub-sub for real-time updates, worker orchestration
- Location: `server/src/index.js`
- Contains: Express app, CORS middleware, WebSocket server, route handlers
- Depends on: PostgreSQL pool, worker-manager module, route modules
- Used by: Frontend client, worker processes via stdio

**Database Layer (PostgreSQL):**
- Purpose: Persistent storage for projects, scenarios, sessions, endpoints, captured calls, metadata
- Location: `server/src/db.js` (connection pool), `db/init.sql` (schema)
- Contains: pg Pool instance, all CRUD queries execute through this
- Depends on: PostgreSQL 16 server (Docker)
- Used by: All route handlers, worker-manager

**Worker Manager (Process Controller):**
- Purpose: Spawn/control Playwright child process, translate worker messages to DB operations
- Location: `server/src/worker-manager.js`
- Contains: Worker lifecycle management, JSON-RPC message handling, API call persistence
- Depends on: Database pool, fs (for body storage), child_process
- Used by: Capture routes, session routes

**Capture Worker (Playwright Browser):**
- Purpose: Automate browser interactions, intercept HTTP requests, send back API call data
- Location: `server/src/worker/capture-worker.js`
- Contains: Playwright browser/context/page, response interception, JSON-RPC message loop
- Depends on: Playwright, readline for stdio
- Used by: Worker-manager (parent process via stdin/stdout)

## Data Flow

**Capture Session Lifecycle:**

1. **Session Start** → `POST /api/capture/start`
   - Create session record in DB (status='active')
   - Spawn Playwright worker process
   - Send `init` command with baseUrl, captureFilter, authStatePath
   - Worker launches browser, loads auth state if available, sends `ready` message

2. **Auto-Start Capture** → Worker sends `ready` → Server sends `start_capture` → Worker enables request interception

3. **API Call Capture** → Playwright intercepts response → Worker sends `api_call` JSON-RPC message
   - Server receives call data, masks sensitive headers
   - Normalizes URL path (UUID/ID → `:id`)
   - Finds or creates endpoint record
   - Saves response body to file
   - Saves captured_call record to DB
   - Broadcasts `call:new` WebSocket message to all connected dashboards

4. **Dashboard Real-time Display** → WebSocket handler in frontend updates local state, re-renders

5. **Session Stop** → `POST /api/capture/{sessionId}/stop`
   - Save auth state to `data/auth/{projectId}.json` if enabled
   - Update session status to 'completed'
   - Kill browser process
   - Broadcast `session:state` with state='completed'

**Pause/Resume Flow:**
- User clicks pause → `POST /api/capture/{sessionId}/pause`
- Server sends `pause` command → Worker stops request interception
- Worker sends `paused` message → Server broadcasts state change
- Resume reverses this, re-enables interception

**State Management:**
- Frontend state: Local reactive objects for projects, scenarios, sessions, captured calls
- Backend state: Worker Map keyed by sessionId holds process reference, state, project config
- Database state: Persistent records for all entities, JSONB columns for flexible metadata
- File state: Response bodies in filesystem, auth state in JSON files

## Key Abstractions

**Session (Session ↔ Worker 1:1 mapping):**
- Purpose: Represents one capture execution with one browser instance
- Examples: `sessions` table, Worker process instance, state machine (spawning→ready→capturing→paused→stopped)
- Pattern: Create session → spawn worker → worker lifecycle → session cleanup

**Endpoint (Normalized API):**
- Purpose: Aggregated view of discovered API endpoints across multiple calls
- Examples: `/api/projects/:id` matches both `/api/projects/123` and `/api/projects/abc-def`
- Pattern: Path normalization on each call, endpoint lookup/creation in `handleApiCall`, call_count increment

**Captured Call (Individual request-response):**
- Purpose: Atomic record of one HTTP request-response pair
- Examples: Row in `captured_calls` table + file in `data/bodies/{sessionId}/{callId}.json`
- Pattern: File I/O for body, DB for metadata + preview, WebSocket broadcast for real-time dashboard

**Worker Message (JSON-RPC over stdio):**
- Purpose: Bidirectional communication between backend and Playwright process
- Examples: `{ method: 'init', params: {...} }`, `{ method: 'api_call', params: {...} }`
- Pattern: Backend sends commands, worker sends notifications; each message has newline terminator

## Entry Points

**Frontend:**
- Location: `frontend/src/main.js`
- Triggers: Browser load on http://localhost:3201
- Responsibilities: Initialize Vue app, setup router, mount to #app element

**Backend HTTP:**
- Location: `server/src/index.js`
- Triggers: `npm run dev` spawns Node process
- Responsibilities: Start Express server on port 3100, setup WebSocket, register route handlers

**Backend Routes:**
- Location: `server/src/routes/*.js`
- Triggers: HTTP requests to `/api/projects`, `/api/scenarios`, `/api/sessions`, `/api/endpoints`, `/api/capture`
- Responsibilities: Parse request, validate, call DB/worker-manager, return JSON response

**Capture Worker:**
- Location: `server/src/worker/capture-worker.js`
- Triggers: Spawned by worker-manager on `startSession()`
- Responsibilities: Launch browser, listen for JSON-RPC commands on stdin, send notifications on stdout

**WebSocket Handler:**
- Location: `server/src/index.js` (wss connection)
- Triggers: Client connects to `/ws`
- Responsibilities: Add client to broadcast set, listen for disconnects

## Error Handling

**Strategy:** Try-catch at route and worker-manager level; non-critical failures don't crash server

**Patterns:**
- Route handlers: Wrap async in `try-catch`, return `error: string` in 4xx/5xx response
- Worker-manager message handling: `handleWorkerMessage()` wrapped in try-catch, sends `method: error` back to worker
- Worker lifecycle: Worker crash updates session to 'aborted', continues serving other projects
- Unhandled rejections: Caught by `process.on('unhandledRejection')` logger, doesn't crash

## Cross-Cutting Concerns

**Logging:**
- Backend: `console.error()` for errors, `console.log()` for info (visible in npm run dev output)
- Worker: stderr for errors, stdout reserved for JSON-RPC messages
- Frontend: Browser console for client-side errors

**Validation:**
- Route-level: Basic body validation (scenario_id, memo params)
- Worker-manager: Existence checks before file operations (project, scenario, session)
- Worker: Playwright timeout handling (waitUntil, timeout options)

**Authentication:**
- Backend: No explicit auth layer (single-user Phase 1); DB model reserves user_id for Phase 3
- Worker: Restores browser auth state from `data/auth/{projectId}.json` on init
- Headers: Sensitive headers (Authorization, Cookie) masked before DB/broadcast via `maskHeaders()` in `normalize.js`

**Sensitive Data Masking:**
- Applied in `worker-manager.js` line 171-172: `maskHeaders(call.requestHeaders)` and `maskHeaders(call.responseHeaders)`
- Applied in `normalize.js` line 25-40: Replaces Authorization/Cookie/X-API-Key with `***MASKED***`
- Auth state file path passed to worker as `authStatePath` (read) and `saveAuthPath` (write) for browser localStorage/cookies

---

*Architecture analysis: 2026-03-19*
