# Codebase Structure

**Analysis Date:** 2026-03-19

## Directory Layout

```
api-capture-tool/
├── CLAUDE.md                      # Project guide for Claude Code
├── README.md                      # Setup and usage instructions
├── docker-compose.yml             # PostgreSQL 16 service definition
├── package.json                   # Root package (E2E tests)
├── package-lock.json              # Dependency lock
├── .env                           # Environment variables (git-ignored)
├── .env.example                   # Environment template
├── .gitignore                     # Git exclusions
├── start.sh                       # Startup script for full stack
├── stop.sh                        # Shutdown script
│
├── .planning/                     # GSD planning documents (generated)
│   └── codebase/                  # Architecture and structure docs
│
├── docs/                          # Project documentation
│   ├── architecture.md            # System design overview
│   └── requirements.md            # Detailed requirements and data model
│
├── db/                            # Database schema
│   └── init.sql                   # DDL for all tables, indexes, constraints
│
├── server/                        # Node.js Express backend (port 3100)
│   ├── package.json               # Backend dependencies (express, pg, ws, playwright)
│   ├── src/
│   │   ├── index.js               # Express app + WebSocket server entry point
│   │   ├── db.js                  # PostgreSQL connection pool
│   │   ├── normalize.js           # URL path normalization + header masking utilities
│   │   ├── worker-manager.js      # Playwright process lifecycle + message handling
│   │   ├── routes/
│   │   │   ├── projects.js        # GET/POST/PUT /api/projects (CRUD)
│   │   │   ├── scenarios.js       # GET/POST/PUT /api/scenarios (CRUD)
│   │   │   ├── sessions.js        # GET /api/sessions (with pagination for calls)
│   │   │   ├── endpoints.js       # GET /api/endpoints (list/detail + discovery)
│   │   │   └── capture.js         # POST /api/capture (start/stop/pause/resume/command)
│   │   └── worker/
│   │       └── capture-worker.js  # Playwright child process (stdio JSON-RPC handler)
│   └── node_modules/              # Installed packages
│
├── frontend/                      # Vue.js 3 dashboard (port 3201)
│   ├── package.json               # Frontend dependencies (vue, vue-router, vite)
│   ├── vite.config.js             # Build configuration
│   ├── index.html                 # HTML entry point
│   ├── src/
│   │   ├── main.js                # Vue app initialization
│   │   ├── router.js              # Vue Router configuration
│   │   ├── App.vue                # Root component + layout
│   │   ├── composables/
│   │   │   ├── useApi.js          # REST API client (GET/POST/PUT/DELETE)
│   │   │   ├── useWebSocket.js    # WebSocket connection + message handler
│   │   │   └── useDialog.js       # Global dialog/modal state management
│   │   └── views/
│   │       ├── ProjectList.vue    # / — List projects + create project form
│   │       ├── ProjectDetail.vue  # /project/:id — Project details + scenarios + endpoints
│   │       ├── ScenarioDetail.vue # /scenario/:id — Scenario info + session controls
│   │       └── CaptureMonitor.vue # /capture/:sessionId — Real-time call log + details
│   └── node_modules/              # Installed packages
│
├── test/                          # E2E testing
│   ├── dummy-app.js               # Mock REST API for testing
│   └── e2e-test.js                # Full integration test scenario
│
└── data/                          # Runtime data (git-ignored)
    ├── bodies/                    # Response body files by session
    │   ├── {sessionId}/
    │   │   ├── {callId}.json      # Individual response body
    │   │   └── ...
    │   └── ...
    └── auth/                      # Saved authentication state (optional)
        ├── {projectId}.json       # Browser localStorage/cookies for project
        └── ...
```

## Directory Purposes

**Root:**
- Purpose: Project root, Docker compose, startup scripts
- Contains: Configuration files, dependency manifests, documentation
- Key files: `docker-compose.yml` (PostgreSQL), `start.sh`/`stop.sh` (automation)

**server/:**
- Purpose: Backend HTTP/WebSocket server
- Contains: Express app, route handlers, worker manager, database layer
- Key files: `index.js` (entry), `worker-manager.js` (orchestration), `routes/*.js` (endpoints)

**server/src/routes/:**
- Purpose: REST API endpoint handlers
- Contains: Five route modules, each handling one logical domain
- Key files: `capture.js` (session control), `sessions.js` (call retrieval/pagination)

**server/src/worker/:**
- Purpose: Playwright child process isolated from backend
- Contains: Single worker script for browser automation
- Key files: `capture-worker.js` (Playwright driver, response interception)

**frontend/:**
- Purpose: Vue.js 3 dashboard UI
- Contains: Components, routing, API client, WebSocket handler
- Key files: `main.js` (bootstrap), `router.js` (navigation), `App.vue` (layout)

**frontend/src/composables/:**
- Purpose: Reusable Vue 3 Composition API logic
- Contains: API client, WebSocket manager, dialog state
- Key files: `useApi.js` (HTTP requests), `useWebSocket.js` (event subscription)

**frontend/src/views/:**
- Purpose: Top-level page components
- Contains: Full-page components mapped to routes
- Key files: `ProjectList.vue` (home), `CaptureMonitor.vue` (real-time logging)

**db/:**
- Purpose: Database schema definition
- Contains: Single SQL file with full DDL
- Key files: `init.sql` (tables, indexes, constraints)

**docs/:**
- Purpose: Project documentation (architecture, requirements)
- Contains: Markdown docs readable by developers
- Key files: `architecture.md` (system design), `requirements.md` (data model + features)

**test/:**
- Purpose: Integration testing
- Contains: Mock API and E2E test scenario
- Key files: `e2e-test.js` (runnable test)

**data/:**
- Purpose: Runtime persistent files
- Contains: Response body JSON files, auth state
- Generated: Yes (created on first session)
- Committed: No (git-ignored)

## Key File Locations

**Entry Points:**
- `server/src/index.js`: Backend HTTP/WebSocket server entry point (spawned by `npm run dev`)
- `frontend/src/main.js`: Frontend Vue app entry point
- `server/src/worker/capture-worker.js`: Worker process spawned by `startSession()`

**Configuration:**
- `.env`: Environment variables (DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, PORT)
- `server/package.json`: Backend deps (express, pg, ws, playwright)
- `frontend/package.json`: Frontend deps (vue, vue-router)
- `vite.config.js`: Build config for frontend dev server

**Core Logic:**
- `server/src/worker-manager.js`: Worker lifecycle + message translation (146 lines, critical)
- `server/src/normalize.js`: Path normalization + header masking (40 lines, reused everywhere)
- `server/src/routes/capture.js`: Session control endpoints (61 lines)

**Testing:**
- `test/dummy-app.js`: Mock API server
- `test/e2e-test.js`: Full test scenario

## Naming Conventions

**Files:**
- Backend: `camelCase.js` (e.g., `worker-manager.js`, `capture-worker.js`)
- Frontend: `PascalCase.vue` (Vue components), `camelCase.js` (composables)
- Database: `snake_case` table and column names (e.g., `captured_calls`, `response_body_path`)

**Directories:**
- Backend: `routes/` (route handlers), `worker/` (subprocess)
- Frontend: `views/` (page components), `composables/` (logic hooks)
- Data: `bodies/` (response bodies by session), `auth/` (auth state by project)

**Database Identifiers:**
- Tables: Plural, snake_case (e.g., `projects`, `captured_calls`)
- Columns: snake_case with underscores (e.g., `project_id`, `response_body_path`)
- Constraints: Implicit (foreign keys auto-named), explicit UNIQUE on (project_id, method, path_pattern)
- Indexes: Prefixed with `idx_` (e.g., `idx_sessions_scenario`)

**Routes:**
- GET `/api/{resource}` — List all
- GET `/api/{resource}/:id` — Get one
- POST `/api/{resource}` — Create
- PUT `/api/{resource}/:id` — Update
- POST `/api/capture/start` — Custom action
- POST `/api/capture/:sessionId/{action}` — Session control (stop, pause, resume, command)

## Where to Add New Code

**New Feature (CRUD endpoint):**
- Primary code: `server/src/routes/{entity}.js` — New router with express.Router()
- Register in: `server/src/index.js` — Add `app.use('/api/{entity}', entityRouter)`
- Database: Update `db/init.sql` with new table or columns
- Frontend: `frontend/src/views/{Entity}.vue` — New page component
- Router: Update `frontend/src/router.js` — Add route entry

**New Component (UI building block):**
- Implementation: `frontend/src/components/{ComponentName}.vue` (create new dir if reusable components needed)
- Use in views: Import and register in `frontend/src/views/*.vue`
- Styling: Scoped `<style>` in component or shared in `frontend/src/assets/styles.css` (if created)

**New Composable (reusable logic):**
- Implementation: `frontend/src/composables/use{Name}.js`
- Export: Function that returns reactive object or methods
- Use in components: `import { use{Name} } from '../composables/use{Name}.js'`

**New Worker Command (Playwright interaction):**
- Worker handler: Add `else if (msg.method === '...')` clause in `server/src/worker/capture-worker.js` stdin listener
- Backend command: Add route in `server/src/routes/capture.js` or use `sendWorkerCommand()`
- Example: Click interaction → `{ method: 'click', params: { selector: '...' } }`

**New Database Table:**
- Definition: Add to `db/init.sql` with appropriate columns, constraints, indexes
- CRUD functions: Export helper from `server/src/routes/{entity}.js` or create dedicated module
- Backup restore: Update `db/init.sql` for consistency

## Special Directories

**data/bodies/{sessionId}/:**
- Purpose: Store individual API response bodies (not in DB)
- Generated: Yes, on first captured call for session
- Committed: No (.gitignore excludes `data/`)
- Cleanup: Manual or via future archival feature; no auto-cleanup

**data/auth/{projectId}.json:**
- Purpose: Cache browser localStorage/cookies for auth reuse across scenarios
- Generated: Yes, on session stop if `scenario.save_auth = true`
- Committed: No (contains auth state)
- Format: Playwright's `context.storageState()` JSON structure
- Restore: On next session init, loaded into browser context via `loadStorageState()`

**node_modules/:**
- Purpose: Installed npm dependencies
- Generated: Yes, by `npm install`
- Committed: No (.gitignore)

---

*Structure analysis: 2026-03-19*
