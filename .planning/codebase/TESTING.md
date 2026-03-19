# Testing Patterns

**Analysis Date:** 2026-03-19

## Test Framework

**Status:** No testing framework installed or configured

**Runner:** None detected
- No `jest.config.js`, `vitest.config.js`, or other test runner config found
- No test dependencies in `package.json` files

**Assertion Library:** None

**Run Commands:** Not applicable — no test infrastructure

---

## Test File Organization

**Current Status:** No test files found

**Search Results:**
- No `.test.js`, `.spec.js`, `.test.ts`, `.spec.ts` files detected anywhere in codebase
- Directory structure: `server/src/`, `server/src/routes/`, `server/src/worker/`, `frontend/src/` — all production code only

---

## Testing Gaps & Recommendations

### Backend (Node.js/Express)

**Critical areas without tests:**

**1. Route Handlers (`server/src/routes/*.js`):**
   - Projects CRUD: `GET /`, `GET /:id`, `POST`, `PUT`, `DELETE`
   - Scenarios CRUD: `GET /`, `GET /:id`, `POST`, `PUT`, `DELETE`
   - Sessions CRUD: `GET /:id`, `GET /:id/calls`, `PUT /:sessionId/calls/:callId/memo`
   - Endpoints: `GET /`, `GET /:id`, `PUT /:id`
   - Capture: `POST /start`, `POST /:sessionId/stop`, `POST /:sessionId/pause`, etc.
   - Risk: No validation of request parameters, no 404/error response testing

**2. Worker Manager (`server/src/worker-manager.js`):**
   - `startSession()`: spawns Playwright worker, sets up stdio communication
   - `handleWorkerMessage()`: processes JSON-RPC from child process
   - `handleApiCall()`: persists API calls, normalizes URLs, handles file I/O
   - Risk: Child process spawning untested; message parsing could fail silently

**3. Utilities (`server/src/normalize.js`):**
   - `normalizePath()`: regex-based URL pattern matching
   - `maskHeaders()`: header sanitization for sensitive values
   - Risk: Edge cases in regex (empty strings, special chars) untested; mask validation unchecked

**4. Capture Worker (`server/src/worker/capture-worker.js`):**
   - Playwright browser lifecycle (launch, context, page)
   - Network request interception and logging
   - Auth state save/restore mechanism
   - Risk: Playwright operations fail silently or logged to stderr only

**5. Database Operations:**
   - All routes use raw SQL with parameterized queries — no ORM
   - Cascade deletes and FK relationships untested
   - Connection pool error handling not verified

### Frontend (Vue.js)

**Critical areas without tests:**

**1. API Composable (`frontend/src/composables/useApi.js`):**
   - `request()` function: fetch wrapper, error handling, JSON parsing
   - Risk: Network error handling not tested; missing 204 response handling could fail

**2. Dialog Composable (`frontend/src/composables/useDialog.js`):**
   - Global state management via refs
   - Promise-based confirm/alert flow
   - Risk: Multiple concurrent dialogs could interfere; promise resolution untested

**3. WebSocket Composable (`frontend/src/composables/useWebSocket.js`):**
   - Connection establishment and reconnection logic
   - Event handler registration/removal
   - Risk: Reconnect timeout (2s) untested; handler cleanup on disconnect untested

**4. Vue Components:**
   - `ProjectList.vue`: list rendering, form validation, delete confirmation
   - `ProjectDetail.vue`: nested data loading, scenario list rendering
   - `ScenarioDetail.vue`: complex form with auth save toggle, capture flow initiation
   - `CaptureMonitor.vue`: real-time updates via WebSocket, call stream rendering
   - Risk: Loading states, error states, edge cases (empty lists, failed API calls) untested

---

## Test Structure Recommendation

### Suggested Setup (Future Implementation)

**Framework:** Vitest (modern, ESM-native, integrates with Vite)

**Backend Test Structure:**
```
server/
├── src/
│   ├── routes/
│   │   ├── projects.js
│   │   └── projects.test.js          ← test co-located
│   ├── worker-manager.js
│   └── worker-manager.test.js
└── vite.config.js                    ← add vitest config
```

**Frontend Test Structure:**
```
frontend/
├── src/
│   ├── composables/
│   │   ├── useApi.js
│   │   └── useApi.test.js            ← test co-located
│   └── views/
│       ├── ProjectList.vue
│       └── ProjectList.test.js       ← test co-located
└── vite.config.js                    ← already has Vite
```

**Installation Command (not yet implemented):**
```bash
npm install -D vitest @vitest/ui happy-dom
# For Node.js backend (mocking fetch, file I/O)
npm install -D nock supertest
# For Vue testing
npm install -D @vue/test-utils
```

---

## What SHOULD Be Tested (Priority Order)

### High Priority

**1. API Route Handlers** — Business logic entry point
```javascript
// server/src/routes/projects.test.js
describe('Projects Routes', () => {
  describe('POST /projects', () => {
    it('should create a project with valid data', async () => {
      const res = await request(app)
        .post('/api/projects')
        .send({ name: 'Test', base_url: 'http://test.local' })
        .expect(201);
      expect(res.body).toHaveProperty('id');
    });

    it('should return 400 on missing required fields', async () => {
      const res = await request(app)
        .post('/api/projects')
        .send({ name: 'Test' })
        .expect(400);
    });
  });

  describe('DELETE /projects/:id', () => {
    it('should cascade delete related endpoints and calls', async () => {
      // Create project, endpoint, session, calls
      // Delete project
      // Verify all related records deleted
    });
  });
});
```

**2. Worker Manager Message Handling** — Core orchestration
```javascript
// server/src/worker-manager.test.js
describe('Worker Manager', () => {
  describe('handleWorkerMessage', () => {
    it('should update state on ready message', () => {
      handleWorkerMessage(sessionId, JSON.stringify({
        method: 'ready'
      }));
      expect(getWorkerState(sessionId)).toBe('ready');
    });

    it('should persist API call with masked headers', async () => {
      await handleApiCall(sessionId, {
        method: 'GET',
        url: 'http://api.test/users/123',
        requestHeaders: { Authorization: 'Bearer secret123' },
        responseStatus: 200,
      });
      const call = await pool.query('SELECT * FROM captured_calls WHERE session_id = $1');
      expect(call.rows[0].request_headers).toContain('***MASKED***');
    });
  });
});
```

**3. Vue Components Rendering & Events** — User-facing logic
```javascript
// frontend/src/views/ProjectList.test.js
describe('ProjectList.vue', () => {
  it('should render project list', async () => {
    const { getByText } = render(ProjectList);
    await waitFor(() => {
      expect(getByText('Project 1')).toBeInTheDocument();
    });
  });

  it('should show form when create button clicked', async () => {
    const { getByText, getByPlaceholderText } = render(ProjectList);
    await fireEvent.click(getByText('+ 新規プロジェクト'));
    expect(getByPlaceholderText('例: 設計情報管理システム')).toBeVisible();
  });
});
```

### Medium Priority

**4. Utility Functions** — Data transformation
```javascript
// server/src/normalize.test.js
describe('normalizePath', () => {
  it('should replace UUIDs with :id', () => {
    const path = '/api/projects/550e8400-e29b-41d4-a716-446655440000/scenarios';
    expect(normalizePath(path)).toBe('/api/projects/:id/scenarios');
  });

  it('should replace numeric IDs with :id', () => {
    expect(normalizePath('/api/users/123/posts/456')).toBe('/api/users/:id/posts/:id');
  });
});

describe('maskHeaders', () => {
  it('should mask Authorization header', () => {
    const headers = { authorization: 'Bearer secret123456789' };
    const masked = maskHeaders(headers);
    expect(masked.authorization).toBe('Bearer s***MASKED***');
  });

  it('should be case-insensitive for header names', () => {
    const masked = maskHeaders({ AUTHORIZATION: 'token' });
    expect(masked.AUTHORIZATION).toBe('***MASKED***');
  });
});
```

**5. Composables** — Vue state management
```javascript
// frontend/src/composables/useDialog.test.js
describe('useDialog', () => {
  it('should resolve promise on confirm', async () => {
    const { confirm, handleConfirm } = useDialog();
    const promise = confirm('Really delete?');
    handleConfirm();
    expect(await promise).toBe(true);
  });

  it('should resolve promise as false on cancel', async () => {
    const { confirm, handleCancel } = useDialog();
    const promise = confirm('Really delete?');
    handleCancel();
    expect(await promise).toBe(false);
  });
});
```

### Low Priority

**6. Integration Tests** — Full flow testing
   - Start session → capture network calls → stop session
   - Create project → create scenario → run capture → verify endpoint detection
   - These are slow and brittle; only test critical paths

---

## What NOT to Test

**Playwright internals** — External library, trust its own tests
- Don't mock Playwright methods; use real browser in integration tests only

**Database schema** — Trust migrations; use real DB or test containers

**Vue Router** — External library; test navigation logic in components, not router internals

---

## Current Test Coverage

**Estimated:** 0%

**No production test files exist.** All assertions are currently manual/manual QA only.

---

## CI/CD Considerations

When testing framework is added, configure:

```bash
# Run tests on commit
npm run test

# Watch mode for development
npm run test:watch

# Generate coverage report
npm run test:coverage

# Add to pre-commit hook (via husky if desired)
```

---

*Testing analysis: 2026-03-19*
