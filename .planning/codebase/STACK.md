# Technology Stack

**Analysis Date:** 2026-03-19

## Languages

**Primary:**
- JavaScript (Node.js) - Backend server, worker processes
- JavaScript (ESM) - Frontend via Vue.js

**Secondary:**
- SQL (PostgreSQL) - Database queries in `server/src/db.js`

## Runtime

**Environment:**
- Node.js 20+ (specified in README.md)
- Current version: v22.19.0

**Package Manager:**
- npm
- Lockfile: `package-lock.json` present (root level)

## Frameworks

**Core:**
- Express.js ^4.21.2 - Backend REST API server (`server/src/index.js`)
- Vue.js 3 ^3.5.13 - Frontend SPA with Composition API + `<script setup>` (`frontend/src/App.vue`)
- Vite 6.1.0 - Frontend build tool and dev server (`frontend/vite.config.js`)

**WebSocket:**
- ws ^8.18.0 - WebSocket server for real-time capture events (`server/src/index.js`, port 3100)

**Browser Automation:**
- Playwright ^1.50.0+ (^1.50.1 in server) - Headless/headed Chromium automation (`server/src/worker/capture-worker.js`)

**Frontend Framework Plugins:**
- @vitejs/plugin-vue ^5.2.3 - Vue SFC compilation for Vite

## Key Dependencies

**Critical:**
- pg ^8.13.1 - PostgreSQL client with connection pooling (`server/src/db.js`)
  - Pool configured: max 20 connections, configurable via environment
- uuid ^11.1.0 - UUID v4 generation for entity IDs (`server/package.json`)

**Infrastructure:**
- cors ^2.8.5 - CORS middleware for Express (`server/src/index.js`)
- dotenv ^16.4.7 - Environment variable loading (`server/src/db.js`, `server/src/index.js`)

**Router:**
- vue-router ^4.5.0 - Frontend SPA routing (`frontend/src/router.js`)

## Configuration

**Environment:**
- Configured via `.env` file (example: `.env.example`)
- dotenv loads from `../../.env` relative to `server/src/index.js`

**Key env vars required:**
- `DB_HOST` - PostgreSQL hostname (default: `localhost`)
- `DB_PORT` - PostgreSQL port (default: `5435`)
- `DB_NAME` - Database name (default: `api_capture`)
- `DB_USER` - Database username (default: `capture`)
- `DB_PASSWORD` - Database password (default: `capture_dev`)
- `PORT` - Express server port (default: `3100`)
- `GEMINI_API_KEY` - Gemini API key for Phase 2 AI analysis (not yet integrated)

**Build:**
- Vite config: `frontend/vite.config.js`
  - Vue plugin enabled
  - Dev server proxy: `/api` → `http://localhost:3100`, `/ws` → `ws://localhost:3100`
  - Port: 3201

## Platform Requirements

**Development:**
- Node.js 20+
- Docker + Docker Compose (for PostgreSQL)
- Playwright requires system dependencies (handled by npm install)

**Production:**
- Node.js 20+
- PostgreSQL 16+ (Docker image: `postgres:16-alpine`)
- Environment variables must be set

## Database

**Provider:**
- PostgreSQL 16-alpine (Docker Compose)
- Connection: TCP via environment variables
- Port: 5435 (mapped from container port 5432)
- Container name: `api-capture-db`
- Initial schema: `db/init.sql` (UUID extension, 10 tables, indexes)

## Architecture Details

**Process Model:**
- Main server: Express + WebSocket (PID tracked in `.backend.pid`)
- Capture worker: Playwright child process communicating via stdio JSON-RPC
  - Spawned per session from `server/src/worker-manager.js`
  - Binary: `server/src/worker/capture-worker.js`

**Development Mode:**
- Backend: `node --watch src/index.js` (reload on file change)
- Frontend: Vite dev server with HMR

**Module System:**
- ESM (import/export) throughout entire codebase
- CommonJS is not used

---

*Stack analysis: 2026-03-19*
