# Codebase Concerns

**Analysis Date:** 2026-03-19

## Tech Debt

**Graceful Worker Process Shutdown:**
- Issue: Worker process termination uses a hard kill after 3-second timeout with no graceful shutdown protocol
- Files: `server/src/worker-manager.js` (lines 285-290)
- Impact: Ongoing cleanup operations may be interrupted; browser context may not close cleanly; file writes could be corrupted or incomplete
- Fix approach: Implement graceful shutdown sequence: send SIGTERM, wait for worker to acknowledge completion via JSON-RPC message, only then force kill if timeout expires. Add explicit cleanup confirmation message from capture-worker before exit.

**Missing Input Validation on API Routes:**
- Issue: API endpoints accept parameters without validation; no schema enforcement for project configs, capture filters, or path normalize rules
- Files: `server/src/routes/projects.js` (lines 32-46), `server/src/routes/scenarios.js` (lines 31-39), `server/src/routes/capture.js` (lines 10-18)
- Impact: Malformed JSON configs could crash the worker or cause silent failures in path normalization logic; no type checking on `base_url` format
- Fix approach: Add request body validation layer using schema validation library (e.g., Zod, Joi) before handler execution. Validate URL format, JSON structure of capture_filter and path_normalize_rules.

**Fire-and-Forget Promise Without Error Boundary:**
- Issue: Aborted session update in worker exit handler uses `.catch()` but logs to console only; no alerting mechanism if session state fails to update
- Files: `server/src/worker-manager.js` (lines 97-98)
- Impact: Database could get out of sync if update fails; user sees "aborted" in worker state but DB still shows "in_progress"
- Fix approach: Wrap database update in try-catch at start of stopSession/abort flow. Consider adding queue for failed state updates to retry.

**SQL Injection Risk in Project Deletion:**
- Issue: Complex multi-step delete operation in projects.js uses unsafe COALESCE with potential NULL inputs; manual FK cleanup rather than CASCADE constraints
- Files: `server/src/routes/projects.js` (lines 66-74)
- Impact: While parameterized queries are used correctly, manual FK cleanup is fragile. If endpoints table delete fails, captured_calls become orphaned
- Fix approach: Update schema to use ON DELETE CASCADE for captured_calls → endpoints, eliminating manual cleanup step. Add transaction to ensure atomicity.

**Missing Rate Limiting on Session Start:**
- Issue: No limit on concurrent sessions per project; `getActiveSessionForProject()` check is simple equality but doesn't prevent rapid successive starts
- Files: `server/src/worker-manager.js` (lines 24-31, 42-44), `server/src/routes/capture.js` (lines 10-18)
- Impact: If frontend sends rapid start requests before first session initializes, multiple workers could spawn; memory/CPU exhaustion possible
- Fix approach: Add mutex/lock for project ID; check both active workers and recent session records (within last 5s). Enforce minimum 1s between start requests.

**Weak Password Masking in Headers:**
- Issue: `maskHeaders()` only masks values with 8+ chars, revealing token length information; masking is substring-based, not hash-based
- Files: `server/src/normalize.js` (lines 25-40)
- Impact: Authorization header length could reveal token type or format; partial tokens visible if < 8 chars
- Fix approach: Replace with SHA-256 hash or fixed-length mask (`[***MASKED***]`) regardless of input length. Document masking approach in schema.

## Known Bugs

**WebSocket Reconnection Loop on Network Timeout:**
- Symptoms: Frontend keeps attempting reconnection every 2 seconds indefinitely even when server is down; no exponential backoff
- Files: `frontend/src/composables/useWebSocket.js` (lines 14-16)
- Trigger: Server shutdown while frontend is open; network partition
- Workaround: Manual page refresh to reset reconnection timer
- Fix: Add exponential backoff with max 30s interval; add user notification after 10 consecutive failed attempts.

**Dialog Promise Leak if Browser Back Navigation:**
- Symptoms: If user navigates back while confirmation dialog is open, resolvePromise closure persists; clicking OK/Cancel after navigation affects wrong page
- Files: `frontend/src/composables/useDialog.js` (lines 10-48)
- Trigger: Open dialog → click browser back → navigate to new page → dialog invisible but handlers still fire
- Workaround: Manual page refresh
- Fix: Clear resolvePromise on route change using router.afterEach hook.

**Playwright Timeout Swallowed in Response Handler:**
- Symptoms: If Playwright fails to read response body due to timeout, error is silently caught; API call record created with null body but no indication of failure
- Files: `server/src/worker/capture-worker.js` (lines 121-136, 155-163)
- Trigger: Large response body (>512KB) or slow network; timeout during buffer read
- Workaround: Manual review of calls with null body_preview
- Fix: Add explicit timeout tracking; if body read fails, set flag in captured call record (e.g., `body_capture_failed: true`).

**Auth State Restore Fails Silently on Corrupted JSON:**
- Symptoms: If saved auth state file is corrupted, context initialization succeeds but auth state is not loaded; user appears logged-out without indication
- Files: `server/src/worker/capture-worker.js` (lines 100-104)
- Trigger: Manual editing of `data/auth/{projectId}.json` or partial write during save
- Workaround: Delete auth state file to force re-login
- Fix: Validate JSON on load; if invalid, log warning and proceed with fresh context. Add rollback mechanism (keep previous version).

**Pagination State Lost on Active Session:**
- Symptoms: If user navigates between pages of captured calls while session is active, new calls don't reflect on current page if beyond page 1
- Files: `frontend/src/views/CaptureMonitor.vue` (lines 115-120, 190-194)
- Trigger: On page 2 → new API calls arrive → call list updates but pagination doesn't reload
- Workaround: Click page 1 to refresh
- Fix: When `isActive` is true, auto-reload current page instead of appending to buffer; or maintain per-page state separately.

## Security Considerations

**Credentials in Browser Console Logs:**
- Risk: Playwright worker logs to stderr; if uncaught exceptions contain request bodies with passwords or API keys, visible in server logs
- Files: `server/src/worker/capture-worker.js` (lines 82-84), `server/src/worker-manager.js` (lines 89-91)
- Current mitigation: Headers are masked by `maskHeaders()` function; but request bodies are not masked before logging
- Recommendations: (1) Mask sensitive request body fields before sending to parent process. (2) Add request body redaction in error handler to strip known sensitive keys (password, api_key, token, credit_card, ssn). (3) Rotate logs regularly.

**Auth State Files Not Encrypted at Rest:**
- Risk: `data/auth/{projectId}.json` contains plaintext cookies and localStorage values; accessible to any process with file permissions
- Files: `server/src/worker-manager.js` (lines 104-110), `server/src/worker/capture-worker.js` (lines 22-26)
- Current mitigation: Documented in UI that auth state is saved; user must opt-in
- Recommendations: (1) Encrypt auth state files using AES-256-GCM at rest with per-project key. (2) Add warning in UI about security implications. (3) Require password/PIN to restore auth state. (4) Auto-delete auth state after N days.

**No Authentication on API Endpoints:**
- Risk: All REST APIs are unauthenticated; anyone with network access to server can create projects, start sessions, view captured data
- Files: `server/src/routes/*.js` - all route handlers
- Current mitigation: None (tool is assumed to run in trusted network)
- Recommendations: (1) Implement JWT-based auth for multi-user deployments. (2) Add documentation about threat model assumptions. (3) Consider firewall/reverse-proxy layer for production.

**Large Response Bodies Stored Uncompressed:**
- Risk: Response bodies up to 512KB stored as JSON in database; if many large responses captured, disk exhaustion possible
- Files: `server/src/worker-manager.js` (lines 200-225), schema `captured_calls.response_body_path`
- Current mitigation: File storage separates from DB; max_body_size_bytes config exists
- Recommendations: (1) Implement gzip compression for stored response files. (2) Add retention policy (e.g., auto-delete bodies > 7 days old). (3) Monitor disk usage; alert when > 80%.

## Performance Bottlenecks

**Full Table Scans in Dashboard Queries:**
- Problem: Project detail and scenario detail queries fetch all related records without pagination
- Files: `server/src/routes/projects.js` (lines 19-26), `server/src/routes/scenarios.js` (lines 21-24)
- Cause: No LIMIT on scenario/endpoint queries; if project has 1000+ endpoints, full load on every project view
- Improvement path: Paginate endpoints list (fetch top 50, show "view all" link). Add COUNT(*) LIMIT optimization.

**Unindexed WebSocket Broadcast to All Clients:**
- Problem: Each API call broadcasts to all connected clients regardless of relevance
- Files: `server/src/worker-manager.js` (lines 252-259)
- Cause: No filtering by sessionId on server-side; clients receive all broadcast messages
- Improvement path: Maintain per-sessionId WebSocket subscription list; only broadcast to relevant clients. Reduces wasted bandwidth.

**Pagination N+1 Query Pattern in Sessions:**
- Problem: Each page load of calls fetches single call without batching call detail queries
- Files: `frontend/src/views/CaptureMonitor.vue` (lines 25-26)
- Cause: Frontend displays call list but detail panel queries single call endpoint
- Improvement path: Include full call detail in initial paginated query if response size permits; or batch load multiple calls in single query.

**Auth State Read on Every Worker Initialization:**
- Problem: Worker reads auth JSON from disk synchronously on init, blocking Playwright setup
- Files: `server/src/worker/capture-worker.js` (lines 100-104)
- Cause: fs.readFileSync blocks event loop
- Improvement path: Move to worker-manager; pass auth state as param instead of file path. Or use fs.promises in worker setup.

## Fragile Areas

**Worker Lifecycle State Machine:**
- Files: `server/src/worker-manager.js` (lines 13, 68-102, 145-163)
- Why fragile: Multiple state transitions happen asynchronously (spawning → ready → capturing → paused → stopped). Missing intermediate state (e.g., "stopping") can cause race conditions if stop() called during init.
- Safe modification: Document all state transitions as comments. Add state validation in every message handler (e.g., only accept 'api_call' if state is 'capturing'). Add state timeout watchers to detect stuck states.
- Test coverage: No unit tests for state machine; only e2e test covers happy path.

**JSON-RPC Message Queue Between Parent and Worker:**
- Files: `server/src/worker-manager.js` (lines 131-136), `server/src/worker/capture-worker.js` (lines 28-85)
- Why fragile: If worker process fills stdout buffer (many rapid messages), parent's stdin buffer can deadlock. No message ACK protocol.
- Safe modification: Implement sliding window flow control; worker only sends N messages per second. Add timeout to sendToWorker if stdin.write fails.
- Test coverage: No stress tests for high-frequency API calls.

**Playwright Page Navigation Error Handling:**
- Files: `server/src/worker/capture-worker.js` (lines 44-55)
- Why fragile: navigate, click, wait all have `.catch(() => {})` that swallow errors; if page.goto fails, silent failure and subsequent commands operate on old page
- Safe modification: Log all caught errors; track page state explicitly. Verify page.url() matches expected after navigation before accepting success.
- Test coverage: No tests for navigation failures.

**Endpoint Aggregation Logic (Path Normalization):**
- Files: `server/src/normalize.js` (lines 8-23), `server/src/worker-manager.js` (lines 174-176)
- Why fragile: Custom regex patterns from project config are not validated; if pattern is invalid, replacement fails silently and wrong endpoints are created
- Safe modification: Validate regex patterns when creating project (test them on sample paths). Add error result if normalization fails; log which rule failed.
- Test coverage: No unit tests for normalizePath function.

## Scaling Limits

**Database Connection Pool Fixed at 20:**
- Current capacity: 20 concurrent DB connections
- Limit: With 1000+ concurrent API calls per session, each call performs DB writes; queuing happens after 20 connections exhaust
- Scaling path: Make pool size configurable via env var (DB_POOL_SIZE). Monitor connection wait times; scale to 50+ for high-volume scenarios.

**Worker Process Memory per Session:**
- Current capacity: Playwright browser instance uses ~150-200MB per session
- Limit: Server with 2GB RAM can run ~10 concurrent sessions before OOM
- Scaling path: Implement worker process pooling or dedicated worker machine. Add memory limits via cgroups. Monitor process.memoryUsage(); warn if > 500MB.

**WebSocket Message Broadcast Overhead:**
- Current capacity: 100 connected browsers receiving 100 API calls/sec = 10,000 messages/sec broadcast
- Limit: Single Node.js process can handle ~50,000 messages/sec; with larger projects this exhausts CPU
- Scaling path: Shard WebSocket connections by project ID. Use Redis Pub/Sub for multi-server broadcast. Implement message compression.

**Response Body File Storage:**
- Current capacity: 500 GB local filesystem storage
- Limit: With 1MB avg response size and 1M calls captured, 1TB storage required
- Scaling path: Move bodies to S3/cloud storage. Implement archive/tiering strategy. Add cleanup policies.

## Dependencies at Risk

**Playwright Version Pinned without Lock:**
- Risk: package.json uses `^1.50.0`; minor version bumps could introduce breaking changes in internal APIs or deprecations
- Impact: If next minor version changes capture response timing or error handling, tests break silently
- Migration plan: Test against latest Playwright version (2.x) when available. Pin exact version in package-lock.json. Add automated tests in CI to catch breaking changes.

**PostgreSQL Schema Assumptions (No Migrations):**
- Risk: No migration system (Flyway, Liquibase, etc.); manual SQL requires coordinated deployment
- Impact: Rolling back schema changes is manual and error-prone; multiple developers can create conflicting schema changes
- Migration plan: Implement migration framework. Create versioned migration files in `db/migrations/`. Add rollback scripts.

**Express Error Handling Framework Missing:**
- Risk: Global error handler in index.js (lines 49-52) catches everything but only logs and returns 500
- Impact: Client gets no actionable error info; debugging production issues difficult
- Migration plan: Replace with error handling middleware that categorizes errors (ValidationError, NotFoundError, etc.) and returns appropriate status codes.

## Missing Critical Features

**Session Recovery After Server Restart:**
- Problem: If server crashes with active session, browser is orphaned; user loses all captured data for that session
- Blocks: Production deployment requires crash-safe operation
- Suggested approach: Implement session recovery: (1) Store session state to persistent queue on each state change. (2) On server restart, reconnect to existing browser processes (if still alive) or mark session as aborted. (3) Provide UI to view partially-captured sessions.

**Concurrent Session Support:**
- Problem: Current code enforces only 1 active session per project; multi-user team usage requires parallel sessions for different users/scenarios
- Blocks: Phase 3 multi-user requirements
- Suggested approach: Remove active session check or replace with per-user sessions. Add session ownership/permissions. Implement test matrix running (multiple scenarios in parallel).

**Backup and Restore:**
- Problem: No backup mechanism for captured data or configuration
- Blocks: Data loss recovery; multi-environment (dev→prod) migration
- Suggested approach: Implement database dump/restore commands. Archive captured_calls to S3 periodically. Export project config as JSON.

## Test Coverage Gaps

**No Unit Tests for Core Logic:**
- What's not tested: `normalizePath()` function, `maskHeaders()` masking logic, path normalization rules application
- Files: `server/src/normalize.js`, `server/src/worker-manager.js`
- Risk: Regression in endpoint aggregation or header masking could go undetected
- Priority: High - these functions are critical to API documentation accuracy and security

**No Worker Lifecycle Tests:**
- What's not tested: Worker state transitions, message ordering, error recovery, timeout handling
- Files: `server/src/worker-manager.js`, `server/src/worker/capture-worker.js`
- Risk: State machine bugs in production crash sessions without warning
- Priority: High - worker is most complex component

**No Error Scenario Testing:**
- What's not tested: Network failures, timeouts, malformed responses, auth failures, concurrent operations
- Files: `server/src/routes/*.js`, `frontend/src/views/*.vue`
- Risk: Production errors only discovered by users
- Priority: Medium - foundational but deferred until Phase 2

**No Load/Stress Tests:**
- What's not tested: High-frequency API call capture (100+ calls/sec), large response bodies (>5MB), concurrent sessions
- Files: `server/src/worker-manager.js`, `server/src/worker/capture-worker.js`
- Risk: Performance bottlenecks or memory leaks only discovered in production
- Priority: Medium - relevant for scaling

**No Accessibility Tests:**
- What's not tested: Keyboard navigation, screen reader support, color contrast, ARIA labels
- Files: `frontend/src/**/*.vue`
- Risk: Tool unusable for users with disabilities
- Priority: Low - not core feature but important for inclusive design

---

*Concerns audit: 2026-03-19*
