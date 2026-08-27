#!/bin/bash

set -e

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_ROOT"

echo "💾 Backing up API Capture Tool database + payloads..."

# Load DB credentials from .env following the repo's convention
# (server/src/db.js: process.env.DB_PASSWORD || 'capture_dev').
if [ -f "$PROJECT_ROOT/.env" ]; then
  set -a
  . "$PROJECT_ROOT/.env"
  set +a
fi

DB_NAME="${DB_NAME:-api_capture}"
DB_USER="${DB_USER:-capture}"
DB_PASSWORD="${DB_PASSWORD:-capture_dev}"
DB_CONTAINER="${DB_CONTAINER:-api-capture-db}"
BACKUP_KEEP="${BACKUP_KEEP:-5}"
BACKUPS_DIR="$PROJECT_ROOT/backups"

# BACKUP_KEEP feeds the only `rm -rf` in this repo — validate it before using it.
if ! [[ "$BACKUP_KEEP" =~ ^[1-9][0-9]*$ ]]; then
  echo -e "${RED}✗ BACKUP_KEEP must be a positive integer (got: '$BACKUP_KEEP')${NC}"
  exit 1
fi

# Container guard: the host has no matching pg_dump/pg_restore binaries and the
# README's documented DB_PORT (5433) does not even match docker-compose (5435),
# so a host-side fallback would silently target the wrong thing. Don't attempt one.
RUNNING="$(docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null || echo "false")"
if [ "$RUNNING" != "true" ]; then
  echo -e "${RED}✗ Container '$DB_CONTAINER' is not running. Run: docker compose up -d${NC}"
  exit 1
fi

if ! docker exec "$DB_CONTAINER" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
  echo -e "${RED}✗ Container '$DB_CONTAINER' is not accepting connections for database '$DB_NAME'. Run: docker compose up -d${NC}"
  exit 1
fi

mkdir -p "$BACKUPS_DIR"

TS="$(date +%Y-%m-%d-%H%M%S)"
STAGING="$BACKUPS_DIR/.tmp-$TS"
FINAL="$BACKUPS_DIR/$TS"

if [ -e "$FINAL" ]; then
  echo -e "${RED}✗ Generation '$TS' already exists at $FINAL — try again in a second.${NC}"
  exit 1
fi

# Build the generation in a staging dir and only publish it once every step has
# succeeded, so a half-written generation is never visible to restore.sh.
cleanup_staging() {
  if [ -d "$STAGING" ]; then
    rm -rf "$STAGING"
  fi
}
trap cleanup_staging EXIT

mkdir -p "$STAGING"

# 1. Dump the database
echo -e "\n${BLUE}1. Dumping database '$DB_NAME'...${NC}"
docker exec -e PGPASSWORD="$DB_PASSWORD" "$DB_CONTAINER" pg_dump -Fc -U "$DB_USER" -d "$DB_NAME" > "$STAGING/db.dump"
echo -e "${GREEN}✓ db.dump written${NC}"

# 2. Archive the payload directories that give the dump meaning
echo -e "\n${BLUE}2. Archiving data/bodies and data/auth...${NC}"
payload_paths=()
[ -d "$PROJECT_ROOT/data/bodies" ] && payload_paths+=("data/bodies")
[ -d "$PROJECT_ROOT/data/auth" ] && payload_paths+=("data/auth")

if [ "${#payload_paths[@]}" -gt 0 ]; then
  # COPYFILE_DISABLE=1 stops macOS bsdtar from scattering AppleDouble entries.
  COPYFILE_DISABLE=1 tar -czf "$STAGING/data.tar.gz" -C "$PROJECT_ROOT" "${payload_paths[@]}"
  echo -e "${GREEN}✓ data.tar.gz written (${payload_paths[*]})${NC}"
else
  echo -e "${BLUE}⚠ No data/bodies or data/auth found — writing a DB-only generation${NC}"
fi

# 3. Write the manifest
echo -e "\n${BLUE}3. Writing manifest...${NC}"

PG_VERSION="$(docker exec "$DB_CONTAINER" postgres --version)"
DB_DUMP_SIZE="$(wc -c < "$STAGING/db.dump" | tr -d ' ')"
if [ -f "$STAGING/data.tar.gz" ]; then
  DATA_TAR_SIZE="$(wc -c < "$STAGING/data.tar.gz" | tr -d ' ')"
else
  DATA_TAR_SIZE="0 (no payload)"
fi

BODIES_COUNT="0"
if [ -d "$PROJECT_ROOT/data/bodies" ]; then
  BODIES_COUNT="$(find "$PROJECT_ROOT/data/bodies" -type f | wc -l | tr -d ' ')"
fi

# Exact, schema-agnostic per-table row counts via query_to_xml.
ROW_COUNTS="$(docker exec -e PGPASSWORD="$DB_PASSWORD" "$DB_CONTAINER" psql -At -F' ' -U "$DB_USER" -d "$DB_NAME" -c "SELECT relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text::bigint FROM pg_stat_user_tables ORDER BY relname;")"

{
  echo "generated_at: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  echo "db_name: $DB_NAME"
  echo "db_user: $DB_USER"
  echo "container: $DB_CONTAINER"
  echo "postgres_version: $PG_VERSION"
  echo "db.dump_bytes: $DB_DUMP_SIZE"
  echo "data.tar.gz_bytes: $DATA_TAR_SIZE"
  echo "data/bodies_file_count: $BODIES_COUNT"
  echo ""
  echo "note: db.dump is pg_dump -Fc (custom format), which zlib-compresses its"
  echo "contents internally, so it is deliberately NOT additionally gzipped — that"
  echo "would buy a couple of percent while costing the ability to pg_restore --list"
  echo "the file in place. data.tar.gz IS gzipped: the JSON bodies are raw text and"
  echo "compress heavily, so the tar is where gzip actually earns its keep."
  echo ""
  echo "row_counts (table count):"
  echo "$ROW_COUNTS"
} > "$STAGING/manifest.txt"

echo -e "${GREEN}✓ manifest.txt written${NC}"

# 4. Publish the generation
mv "$STAGING" "$FINAL"
echo -e "\n${GREEN}✓ Generation published: $FINAL${NC}"

# 5. Prune old generations, keep only the newest BACKUP_KEEP
generations=()
while IFS= read -r line; do
  [ -n "$line" ] && generations+=("$line")
done < <(ls -1 "$BACKUPS_DIR" | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$' | sort)

TOTAL="${#generations[@]}"
if [ "$TOTAL" -gt "$BACKUP_KEEP" ]; then
  PRUNE_COUNT=$((TOTAL - BACKUP_KEEP))
  i=0
  while [ "$i" -lt "$PRUNE_COUNT" ]; do
    name="${generations[$i]}"
    if [ -n "$name" ]; then
      echo -e "${BLUE}Pruning old generation: $name${NC}"
      rm -rf "$BACKUPS_DIR/$name"
    fi
    i=$((i + 1))
  done
fi

KEPT="$(ls -1 "$BACKUPS_DIR" | grep -cE '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$')"
GEN_SIZE="$(du -sh "$FINAL" | cut -f1 | tr -d ' ')"

echo -e "\n${GREEN}✅ Backup complete: $FINAL ($GEN_SIZE) — $KEPT generation(s) retained${NC}\n"
