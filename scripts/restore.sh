#!/bin/bash

set -e

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_ROOT"

usage() {
  echo "Usage: $0 [GENERATION] [--yes|-y]"
  echo "  Restore a backup generation into the live database and data/ directories."
  echo "  GENERATION defaults to the newest generation under backups/ if omitted."
}

# Argument parsing (order-insensitive)
YES=0
GEN_ARG=""
for arg in "$@"; do
  case "$arg" in
    --yes|-y)
      YES=1
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    -*)
      echo -e "${RED}✗ Unrecognised option: $arg${NC}" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [ -z "$GEN_ARG" ]; then
        GEN_ARG="$arg"
      fi
      ;;
  esac
done

# Strip trailing slash / backups/ prefix so tab-completion and the plain
# generation name both resolve.
GEN_ARG="${GEN_ARG%/}"
GEN_ARG="${GEN_ARG#backups/}"

echo "♻️  Restoring API Capture Tool database + payloads..."

# Load DB credentials from .env following the repo's convention.
if [ -f "$PROJECT_ROOT/.env" ]; then
  set -a
  . "$PROJECT_ROOT/.env"
  set +a
fi

DB_NAME="${DB_NAME:-api_capture}"
DB_USER="${DB_USER:-capture}"
DB_PASSWORD="${DB_PASSWORD:-capture_dev}"
DB_CONTAINER="${DB_CONTAINER:-api-capture-db}"
BACKUPS_DIR="$PROJECT_ROOT/backups"

# Same container guard as backup.sh — no host-side fallback.
RUNNING="$(docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null || echo "false")"
if [ "$RUNNING" != "true" ]; then
  echo -e "${RED}✗ Container '$DB_CONTAINER' is not running. Run: docker compose up -d${NC}"
  exit 1
fi

if ! docker exec "$DB_CONTAINER" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
  echo -e "${RED}✗ Container '$DB_CONTAINER' is not accepting connections for database '$DB_NAME'. Run: docker compose up -d${NC}"
  exit 1
fi

# List generations with the same regex + sort that backup.sh prunes with.
generations=()
while IFS= read -r line; do
  [ -n "$line" ] && generations+=("$line")
done < <(ls -1 "$BACKUPS_DIR" 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$' | sort)

if [ "${#generations[@]}" -eq 0 ]; then
  echo -e "${RED}✗ backups/ holds no generation. Run ./scripts/backup.sh first.${NC}"
  exit 1
fi

# Resolve the requested generation.
if [ -z "$GEN_ARG" ]; then
  GEN="${generations[${#generations[@]}-1]}"
  echo -e "${BLUE}No generation specified — auto-selected newest: $GEN${NC}"
else
  FOUND=0
  for g in "${generations[@]}"; do
    if [ "$g" = "$GEN_ARG" ]; then
      FOUND=1
      break
    fi
  done
  if [ "$FOUND" -eq 0 ]; then
    echo -e "${RED}Unknown generation: $GEN_ARG${NC}"
    echo "Available generations:"
    for g in "${generations[@]}"; do
      GA=""
      if [ -f "$BACKUPS_DIR/$g/manifest.txt" ]; then
        GA="$(grep '^generated_at:' "$BACKUPS_DIR/$g/manifest.txt" | head -1)"
      fi
      echo "  $g  $GA"
    done
    exit 1
  fi
  GEN="$GEN_ARG"
fi

GEN_DIR="$BACKUPS_DIR/$GEN"

# Validate the resolved generation before touching anything.
if [ ! -s "$GEN_DIR/db.dump" ]; then
  echo -e "${RED}✗ $GEN_DIR/db.dump is missing or empty — cannot restore.${NC}"
  exit 1
fi

HAS_PAYLOAD=1
if [ ! -f "$GEN_DIR/data.tar.gz" ]; then
  HAS_PAYLOAD=0
  echo -e "${BLUE}⚠ This generation is DB-only (no data.tar.gz) — data/bodies and data/auth will not be touched.${NC}"
fi

# Confirmation, unless --yes/-y was passed.
if [ "$YES" -ne 1 ]; then
  echo ""
  echo "About to restore generation: $GEN"
  if [ -f "$GEN_DIR/manifest.txt" ]; then
    grep '^generated_at:' "$GEN_DIR/manifest.txt" | head -1
    echo ""
    echo "Row counts recorded in this generation:"
    awk '/^row_counts/{flag=1; next} flag' "$GEN_DIR/manifest.txt"
  fi
  echo ""
  echo "Target database: $DB_NAME (container $DB_CONTAINER)"
  if [ "$HAS_PAYLOAD" -eq 1 ]; then
    echo "Current data/bodies and data/auth (if present) will be moved aside, not deleted."
  fi
  echo ""

  if [ ! -t 0 ]; then
    echo -e "${RED}✗ stdin is not a TTY — refusing to prompt. Pass --yes to confirm non-interactively.${NC}"
    exit 1
  fi

  read -r -p "Type 'yes' to proceed: " CONFIRM
  if [ "$CONFIRM" != "yes" ]; then
    echo -e "${RED}✗ Aborted — no changes made.${NC}"
    exit 1
  fi
fi

# Payload restore, with a rollback net — displace, never delete.
displaced=()
if [ "$HAS_PAYLOAD" -eq 1 ]; then
  echo ""
  echo -e "${BLUE}Restoring payload...${NC}"
  RESTORE_TS="$(date +%Y-%m-%d-%H%M%S)"
  for dir in bodies auth; do
    if [ -d "$PROJECT_ROOT/data/$dir" ]; then
      mv "$PROJECT_ROOT/data/$dir" "$PROJECT_ROOT/data/${dir}.pre-restore-$RESTORE_TS"
      displaced+=("data/${dir}.pre-restore-$RESTORE_TS")
      echo -e "${BLUE}  Moved aside: data/$dir -> data/${dir}.pre-restore-$RESTORE_TS${NC}"
    fi
  done
  tar -xzf "$GEN_DIR/data.tar.gz" -C "$PROJECT_ROOT"
  echo -e "${GREEN}✓ Payload restored from $GEN_DIR/data.tar.gz${NC}"
fi

# Database restore. No --exit-on-error: --clean legitimately produces drop-time
# noise, and aborting halfway is worse than finishing. Treat the log as evidence.
echo ""
echo -e "${BLUE}Restoring database...${NC}"

RESTORE_LOG="$(mktemp -t apicapture-restore)"
cleanup_log() {
  [ -f "$RESTORE_LOG" ] && rm -f "$RESTORE_LOG"
}
trap cleanup_log EXIT

DEGRADED=0
if ! docker exec -i -e PGPASSWORD="$DB_PASSWORD" "$DB_CONTAINER" pg_restore --clean --if-exists --no-owner -U "$DB_USER" -d "$DB_NAME" < "$GEN_DIR/db.dump" > "$RESTORE_LOG" 2>&1; then
  DEGRADED=1
fi
if grep -q 'errors ignored on restore' "$RESTORE_LOG"; then
  DEGRADED=1
fi

if [ "$DEGRADED" -eq 1 ]; then
  echo -e "${RED}⚠ pg_restore reported issues:${NC}"
  cat "$RESTORE_LOG"
else
  echo -e "${GREEN}✓ Database restored${NC}"
fi

# Post-restore proof, always printed.
echo ""
echo -e "${BLUE}Post-restore row counts:${NC}"
docker exec -e PGPASSWORD="$DB_PASSWORD" "$DB_CONTAINER" psql -At -F' ' -U "$DB_USER" -d "$DB_NAME" -c "SELECT relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text::bigint FROM pg_stat_user_tables ORDER BY relname;"

if [ -f "$GEN_DIR/manifest.txt" ]; then
  echo ""
  echo -e "${BLUE}Manifest-recorded row counts (for comparison):${NC}"
  awk '/^row_counts/{flag=1; next} flag' "$GEN_DIR/manifest.txt"
fi

if [ "${#displaced[@]}" -gt 0 ]; then
  echo ""
  echo -e "${BLUE}Previous data moved aside to: ${displaced[*]}${NC}"
  echo "Once you have confirmed the restore looks correct, remove them with:"
  echo "  rm -rf ${displaced[*]}"
fi

if [ "$DEGRADED" -eq 1 ]; then
  echo -e "\n${RED}❌ Restore completed with issues — see log above.${NC}\n"
  exit 1
fi

echo -e "\n${GREEN}✅ Restore complete: $GEN${NC}\n"
