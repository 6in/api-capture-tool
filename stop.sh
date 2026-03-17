#!/bin/bash

echo "🛑 Stopping API Capture Tool..."

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"

# 1. Stop Backend
if [ -f "$PROJECT_ROOT/.backend.pid" ]; then
  BACKEND_PID=$(cat "$PROJECT_ROOT/.backend.pid")
  if kill -0 $BACKEND_PID 2>/dev/null; then
    echo -e "${BLUE}Stopping Backend (PID: $BACKEND_PID)...${NC}"
    kill $BACKEND_PID 2>/dev/null || true
    sleep 1
    echo -e "${GREEN}✓ Backend stopped${NC}"
  fi
  rm "$PROJECT_ROOT/.backend.pid"
fi

# 2. Stop Frontend
if [ -f "$PROJECT_ROOT/.frontend.pid" ]; then
  FRONTEND_PID=$(cat "$PROJECT_ROOT/.frontend.pid")
  if kill -0 $FRONTEND_PID 2>/dev/null; then
    echo -e "${BLUE}Stopping Frontend (PID: $FRONTEND_PID)...${NC}"
    kill $FRONTEND_PID 2>/dev/null || true
    sleep 1
    echo -e "${GREEN}✓ Frontend stopped${NC}"
  fi
  rm "$PROJECT_ROOT/.frontend.pid"
fi

# 3. Stop PostgreSQL
echo -e "${BLUE}Stopping PostgreSQL...${NC}"
cd "$PROJECT_ROOT"
docker compose down
echo -e "${GREEN}✓ PostgreSQL stopped${NC}"

echo -e "\n${GREEN}✅ All services stopped!${NC}\n"
