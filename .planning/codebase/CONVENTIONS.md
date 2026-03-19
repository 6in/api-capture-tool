# Coding Conventions

**Analysis Date:** 2026-03-19

## Naming Patterns

**Files:**
- Server route modules: `[resource].js` (e.g., `projects.js`, `scenarios.js`, `endpoints.js`) — located in `server/src/routes/`
- Vue components: PascalCase with `.vue` extension (e.g., `ProjectList.vue`, `ScenarioDetail.vue`) — located in `frontend/src/views/`
- Composables: `use[Feature].js` (e.g., `useApi.js`, `useDialog.js`, `useWebSocket.js`) — located in `frontend/src/composables/`
- Utility modules: descriptive lowercase with hyphens (e.g., `capture-worker.js`, `worker-manager.js`) — located in `server/src/worker/` or `server/src/`
- Database module: `db.js` — singleton pool instance

**Functions:**
- camelCase for all function names (sync and async)
- Verb-first naming: `get*()`, `set*()`, `send*()`, `handle*()`, `start*()`, `stop*()`, `pause*()`, `resume*()`, etc.
- Examples: `getWorkerState()`, `startSession()`, `maskHeaders()`, `normalizePath()`, `sendToWorker()`, `handleWorkerMessage()`
- Handler functions for routes: named per action: `createProject()`, `deleteProject()`, `updateScenario()` (used in route callbacks)

**Variables:**
- Local state: camelCase (e.g., `sessionId`, `projectId`, `baseUrl`, `captureFilter`, `responseBody`)
- Database column references: snake_case matching database schema (e.g., `project_id`, `scenario_id`, `created_at`, `updated_at`, `response_headers`)
- Maps/collections: descriptive plural or singular with Map/Set context (e.g., `workers` Map, `clients` Set, `handlers` Map)
- React/Vue refs: same as variables, .value access is Vue-specific (e.g., `const projects = ref([])` → `projects.value`)
- boolean flags: `is*`, `has*`, `should*`, `can*` prefix (e.g., `capturing`, `connecting`, `starting`, but also `visible`, `editing`, `showForm`)

**Types:**
- JSON objects match database schema: use snake_case for consistency with DB fields
- API request/response objects use snake_case keys (e.g., `{ project_id, scenario_id, created_at }`)
- Internal object keys match their origin: request body fields → snake_case, derived state → camelCase

## Code Style

**Formatting:**
- No linter or formatter tool configured — Vite default (no ESLint/.prettierrc detected)
- Implicit style conventions observed: 2-space indentation, semicolons throughout
- Line length: generally kept under 100 characters for readability
- Object/array formatting: single-line when short, multi-line when complex with trailing commas

**Linting:**
- No formal linting tool (no .eslintrc, biome.json, or ESLint config found)
- Code follows implicit Node.js/Vue community standards

**Example formatting pattern from `server/src/index.js`:**
```javascript
app.use(cors());
app.use(express.json({ limit: '2mb' }));

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
```

**Example Vue formatting from `frontend/src/views/ProjectList.vue`:**
```vue
<script setup>
import { ref, onMounted } from 'vue';
import { useApi } from '../composables/useApi.js';

const api = useApi();
const projects = ref([]);
const loading = ref(true);
</script>
```

## Import Organization

**Order (JavaScript/Node.js):**
1. Node.js built-in modules (e.g., `import { createServer } from 'http'`, `import fs from 'fs/promises'`)
2. Third-party packages (e.g., `import express from 'express'`, `import { chromium } from 'playwright'`)
3. Local application modules (e.g., `import pool from './db.js'`, `import { maskHeaders } from './normalize.js'`)
4. Empty line between groups

**Example from `server/src/index.js`:**
```javascript
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

import pool from './db.js';
import projectsRouter from './routes/projects.js';
import { setWsBroadcast } from './worker-manager.js';
```

**Order (Vue):**
1. Vue core (e.g., `import { ref, onMounted } from 'vue'`)
2. Vue Router (e.g., `import { useRouter } from 'vue-router'`)
3. Local composables (e.g., `import { useApi } from '../composables/useApi.js'`)

**Path Aliases:**
- No alias configuration detected — relative paths used throughout
- Relative imports: use `../` for parent directories (e.g., `'../composables/useApi.js'`)

## Error Handling

**Patterns:**
- **Route handlers:** try-catch wrapping; errors caught and returned as JSON with status code
  ```javascript
  router.post('/start', async (req, res) => {
    try {
      const session = await startSession(scenario_id, memo);
      res.status(201).json(session);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
  ```
- **Global error handler:** Express middleware at bottom of `server/src/index.js`
  ```javascript
  app.use((err, req, res, next) => {
    console.error('[Server Error]', err.message);
    res.status(500).json({ error: err.message });
  });
  ```
- **Unhandled rejections:** Explicit handler to prevent server crash
  ```javascript
  process.on('unhandledRejection', (reason) => {
    console.error('[UnhandledRejection]', reason?.stack || reason);
  });
  ```
- **Fire-and-forget Promises:** Always `.catch()` to prevent unhandled rejections
  ```javascript
  pool.query(...).catch(err => console.error('[Context]', err.message));
  ```
- **Vue composables:** async operations use try-catch blocks in functions
  ```javascript
  async function startCapture() {
    starting.value = true;
    try {
      const session = await api.post('/capture/start', {...});
      router.push(`/capture/${session.id}`);
    } catch (err) {
      dialog.alert(err.message);
      starting.value = false;
    }
  }
  ```
- **Data retrieval:** Empty result check: `if (!rows.length) return res.status(404).json({ error: 'Not found' })`

## Logging

**Framework:** console object (no dedicated logging library)

**Patterns:**
- **Info/trace:** `console.log()`
- **Errors:** `console.error('[Context]', message)` — context in brackets for filtering
- **Worker logging:** `console.error('[Worker ${sessionId}]', message)`
- **Server logging:** `console.error('[Server Error]', err.message)` or `console.error('[UnhandledRejection]', reason)`
- **Debug helpers:** Not standardized; server occasionally logs state changes
- **No logs in frontend:** Vue components use dialog system for user feedback; no console usage for errors

**Log format:** `[Subsystem] message` — helps identify source quickly

## Comments

**When to Comment:**
- Complex algorithms or non-obvious logic (e.g., "Normalize URL paths to patterns")
- Important business logic or edge cases (e.g., "captured_calls.endpoint_id FK is not CASCADE, so NULL it first")
- Section headers for major blocks (e.g., "// REST routes", "// WebSocket server", "// Handle stdout")

**JSDoc/TSDoc:**
- Not used — Project is JavaScript without TypeScript
- Inline comments preferred over documentation blocks

**Example from `server/src/routes/projects.js`:**
```javascript
// Update project
router.put('/:id', async (req, res) => {
  const { name, base_url, description, ... } = req.body;
  // ...
});
```

**Example from `server/src/worker-manager.js`:**
```javascript
// Active workers: sessionId → { process, state, buffer }
const workers = new Map();

// Auth state file path (per project)
const authStatePath = resolve(__dirname, `../../data/auth/${project.id}.json`);
```

## Function Design

**Size:**
- Route handlers: 2-20 lines typically; logic extracted to separate functions for reuse
- Business logic functions: 5-30 lines; if longer, consider splitting
- Worker-related: larger functions acceptable (e.g., `handleWorkerMessage()` 20 lines, `handleApiCall()` 100+ lines due to DB operations)

**Parameters:**
- Route handlers: `(req, res)` standard; no middleware chain parameters exposed
- Business functions: explicit parameters, avoid large object spreading
- Example: `async function handleApiCall(sessionId, call)` — clear what's needed

**Return Values:**
- Async functions: always return Promise
- Database queries: destructure `{ rows }` immediately
- Route handlers: return via `res.json()`, `res.status().json()`, etc. (no explicit return)
- Composables: return object with all public methods and state refs

## Module Design

**Exports:**
- Server: default export is router (Express Router)
  ```javascript
  export default router;
  ```
- Database: default export is pool instance
  ```javascript
  export default pool;
  ```
- Utilities: named exports for functions, sometimes default export
  ```javascript
  export function maskHeaders(headers) { ... }
  export function normalizePath(urlPath, rules) { ... }
  ```
- Composables: named export of composable function
  ```javascript
  export function useApi() { ... }
  export function useDialog() { ... }
  ```
- Vue components: default SFC export (implicit via `.vue` file)

**Barrel Files:**
- Not used — each module imported directly
- Example: `import pool from '../db.js'` not `import { pool } from '../index.js'`

**Module Coupling:**
- Worker-manager is central: imports `db.js`, `normalize.js`, manages all worker lifecycle
- Routes layer: imports `db.js`, calls worker-manager for capture operations
- Frontend: composables are utilities; components import composables as needed
- No circular dependencies observed

---

*Convention analysis: 2026-03-19*
