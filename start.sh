#!/bin/bash

set -e

echo "🚀 Starting API Capture Tool..."

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_ROOT"

# This script ends with `wait`, so Ctrl+C is the normal way to end it. Without a
# trap that path skips stop.sh entirely — and with it the pre-shutdown database
# backup. Route SIGINT/SIGTERM through the same shutdown as ./stop.sh.
cleanup() {
  trap - INT TERM              # a second Ctrl+C must not re-enter the handler
  echo -e "\n${BLUE}Shutting down...${NC}"
  "$PROJECT_ROOT/stop.sh" || echo -e "${BLUE}⚠ stop.sh reported an error — continuing${NC}"
  exit 0
}
trap cleanup INT TERM

# Free a TCP port if a previous run left a process listening on it.
# Prevents "EADDRINUSE" / "Failed running 'src/index.js'" on restart.
free_port() {
  local port=$1
  local pids
  pids=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true)
  if [ -n "$pids" ]; then
    echo -e "  ${BLUE}⚠ Port $port in use (PIDs: $pids) — stopping existing process...${NC}"
    kill $pids 2>/dev/null || true
    sleep 1
    pids=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true)
    [ -n "$pids" ] && kill -9 $pids 2>/dev/null || true
  fi
}

# 1. Install dependencies
echo -e "\n${BLUE}1. Installing Backend dependencies...${NC}"
cd server
npm install
echo -e "${GREEN}✓ Backend dependencies installed${NC}"

echo -e "\n${BLUE}2. Installing Playwright browser (Chromium)...${NC}"
npx playwright install chromium
echo -e "${GREEN}✓ Playwright Chromium ready${NC}"

echo -e "\n${BLUE}3. Installing Frontend dependencies...${NC}"
cd ../frontend
npm install
echo -e "${GREEN}✓ Frontend dependencies installed${NC}"

cd "$PROJECT_ROOT"

# 4. Start PostgreSQL
echo -e "\n${BLUE}4. Starting PostgreSQL...${NC}"
docker compose up -d
echo -e "${GREEN}✓ PostgreSQL started${NC}"

# 5. Start Backend
echo -e "\n${BLUE}5. Starting Backend (port 3100)...${NC}"
free_port 3100
cd server
npm run dev &
BACKEND_PID=$!
echo -e "${GREEN}✓ Backend started (PID: $BACKEND_PID)${NC}"

# 6. Start Frontend
echo -e "\n${BLUE}6. Starting Frontend (port 3201)...${NC}"
free_port 3201
cd ../frontend
npm run dev &
FRONTEND_PID=$!
echo -e "${GREEN}✓ Frontend started (PID: $FRONTEND_PID)${NC}"

# Save PIDs for stop script
echo "$BACKEND_PID" > "$PROJECT_ROOT/.backend.pid"
echo "$FRONTEND_PID" > "$PROJECT_ROOT/.frontend.pid"

echo -e "\n${GREEN}✅ All services started!${NC}"
echo -e "\n📍 Dashboard: ${BLUE}http://localhost:3201${NC}"
echo -e "📍 Backend API: ${BLUE}http://localhost:3100${NC}"
echo -e "📍 Database: ${BLUE}localhost:5435${NC}"
echo -e "\n💡 To stop all services, run: ${BLUE}./stop.sh${NC} (or press Ctrl+C — same shutdown, backup included)\n"

# Keep script running
wait
