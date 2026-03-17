#!/bin/bash

set -e

echo "🚀 Starting API Capture Tool..."

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_ROOT"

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
cd server
npm run dev &
BACKEND_PID=$!
echo -e "${GREEN}✓ Backend started (PID: $BACKEND_PID)${NC}"

# 6. Start Frontend
echo -e "\n${BLUE}6. Starting Frontend (port 3201)...${NC}"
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
echo -e "\n💡 To stop all services, run: ${BLUE}./stop.sh${NC}\n"

# Keep script running
wait
