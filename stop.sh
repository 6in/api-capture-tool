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

# 2b. Fallback: kill anything still listening on the dev ports.
# Handles orphaned processes / stale PID files (node --watch and vite spawn
# child processes whose PIDs differ from the saved ones).
for port in 3100 3201; do
  PIDS=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true)
  if [ -n "$PIDS" ]; then
    echo -e "${BLUE}Freeing port $port (PIDs: $PIDS)...${NC}"
    kill $PIDS 2>/dev/null || true
    sleep 1
    PIDS=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true)
    [ -n "$PIDS" ] && kill -9 $PIDS 2>/dev/null || true
    echo -e "${GREEN}✓ Port $port freed${NC}"
  fi
done

# 3. Backup database
# Prefer $PROJECT_ROOT (derived from $0), but fall back to the current
# directory's scripts/backup.sh if that path is not executable — covers the
# case where this script is invoked as a copy from elsewhere while cwd is
# still the real project root.
BACKUP_SCRIPT="$PROJECT_ROOT/scripts/backup.sh"
if [ ! -x "$BACKUP_SCRIPT" ] && [ -x "$(pwd)/scripts/backup.sh" ]; then
  BACKUP_SCRIPT="$(pwd)/scripts/backup.sh"
fi

if [ "$SKIP_BACKUP" = "1" ]; then
  echo -e "${BLUE}Skipping backup (SKIP_BACKUP=1)${NC}"
elif [ -x "$BACKUP_SCRIPT" ]; then
  echo -e "${BLUE}Backing up database...${NC}"
  if "$BACKUP_SCRIPT"; then
    echo -e "${GREEN}✓ Database backed up${NC}"
  else
    echo -e "${RED}⚠ Backup failed — continuing shutdown anyway${NC}"
  fi
else
  echo -e "${RED}⚠ scripts/backup.sh not found or not executable — skipping backup${NC}"
fi

# 4. Stop PostgreSQL
echo -e "${BLUE}Stopping PostgreSQL...${NC}"
cd "$PROJECT_ROOT"
docker compose down
echo -e "${GREEN}✓ PostgreSQL stopped${NC}"

echo -e "\n${GREEN}✅ All services stopped!${NC}\n"
