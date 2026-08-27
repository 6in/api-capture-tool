---
phase: quick-260826-lrt
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - scripts/backup.sh
  - scripts/restore.sh
  - stop.sh
  - .gitignore
  - README.md
autonomous: true
requirements:
  - QUICK-LRT-01   # scripts/backup.sh — pg_dump -Fc + data/ snapshot + timestamped generation + gzip + retention + .gitignore
  - QUICK-LRT-02   # scripts/restore.sh — restore a generation (default newest), confirm prompt, --yes, list on bad arg
  - QUICK-LRT-03   # stop.sh hook — backup before `docker compose down`, SKIP_BACKUP=1 opt-out, failure must not abort shutdown

estimate:
  tokens: 56000
  raw_tokens: 35000
  tasks: 3
  confidence: low        # zero calibration samples in this project — no .planning/config.json, no prior quick-task history

must_haves:
  truths:
    - "Running ./scripts/backup.sh creates backups/<YYYY-MM-DD-HHMMSS>/ containing db.dump, data.tar.gz and manifest.txt"
    - "After a backup run only the newest BACKUP_KEEP generations remain (default 5, env-overridable)"
    - "./scripts/restore.sh --yes restores DB rows and data/bodies + data/auth from the newest generation"
    - "./scripts/restore.sh <unknown-generation> prints the list of available generations and exits non-zero"
    - "./stop.sh writes a new backup generation before the containers go down"
    - "./stop.sh exits 0 and still runs `docker compose down` even when the backup step fails"
    - "SKIP_BACKUP=1 ./stop.sh shuts down without producing a generation"
    - "backups/ is untracked by git"
  artifacts:
    - scripts/backup.sh      # executable
    - scripts/restore.sh     # executable
    - stop.sh                # modified — backup hook
    - .gitignore             # modified — backups/
    - README.md              # modified — backup/restore section + env vars
  key_links:
    - "stop.sh -> scripts/backup.sh: invocation must be textually and executionally BEFORE `docker compose down`, and wrapped so a non-zero exit cannot abort the shutdown"
    - "backup.sh -> `docker exec api-capture-db pg_dump`: dump/restore binaries live in the container, the host has none and the README's DB_PORT (5433) does not even match docker-compose (5435)"
    - "restore.sh generation resolution -> the exact on-disk layout backup.sh writes (db.dump + data.tar.gz + manifest.txt); the two scripts share this contract and must not drift"
    - "retention prune -> the generation-name regex: the prune loop is the only `rm -rf` in the repo and must never receive a path it did not itself match"
---

<objective>
Give the api-capture-tool dev environment a working backup/restore mechanism: `scripts/backup.sh`,
`scripts/restore.sh`, and an automatic backup hook in `stop.sh`.

Purpose: on 2026-07-24 a Docker Desktop volume wipe destroyed `api-capture-tool_pgdata`. The volume
was re-created empty on 2026-08-26 and every table is now 0 rows. `data/bodies/` (491 JSON files, 9MB)
survived on the host but is orphaned — the URL/method metadata that gives those files meaning lived
only in the DB. There was no backup mechanism of any kind in the repo. This plan makes the loss
non-repeatable and makes the DB + payload directories restorable as one unit.

Output: two new executable scripts under `scripts/`, a guarded hook in `stop.sh`, `backups/` ignored
by git, and a README section documenting the layout and the env knobs.

## Generation layout (decided here — the two scripts share this contract)

A generation is a directory `backups/YYYY-MM-DD-HHMMSS/` containing exactly:

| File | What it is |
|---|---|
| `db.dump` | `pg_dump -Fc` custom-format dump of `api_capture` |
| `data.tar.gz` | gzipped tar of `data/bodies` and `data/auth`, rooted at the project root |
| `manifest.txt` | plain-text metadata: timestamp, container, pg version, artifact byte sizes, per-table row counts |

**What is gzipped, and why not everything** (the requirement explicitly asks this to be decided and
documented): `data.tar.gz` is gzipped. `db.dump` is **not** additionally gzipped, because `pg_dump -Fc`
already zlib-compresses its contents internally — wrapping it in gzip buys a couple of percent while
costing the ability to `pg_restore --list` the file in place. The manifest states this so nobody
later "fixes" the asymmetry. The 9MB of JSON bodies, by contrast, are raw text and compress heavily,
so the tar is where gzip actually earns its keep.

The timestamp format `YYYY-MM-DD-HHMMSS` is chosen so that **lexicographic sort equals chronological
sort** — this is what lets retention and "newest generation" work with plain `sort` on macOS, with no
`date -d`, no GNU `stat`, and no mtime inspection.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@CLAUDE.md
@.planning/codebase/CONVENTIONS.md

Shell house style to match — read both, do not invent a different style:
@start.sh
@stop.sh

Facts the scripts depend on:
@docker-compose.yml
@.gitignore

Established facts (already verified during planning — do not re-derive):
- Container name `api-capture-db`, image `postgres:16-alpine` (BusyBox userland — no GNU coreutils inside).
- DB `api_capture`, user `capture`, password `capture_dev`.
- The repo's credential convention is `.env` at the project root read with `${VAR:-default}` fallbacks;
  `server/src/db.js` does exactly this (`process.env.DB_PASSWORD || 'capture_dev'`) and `.env.example`
  carries the same defaults. The scripts must follow that convention, not hardcode a fresh literal.
- `data/bodies` (9.0M) and `data/auth` (4.0K, one JSON) both exist today and are both gitignored.
- There is NO test framework in this repo (`.planning/codebase/TESTING.md`) — verification for this
  plan is running the scripts for real against the live container, not unit tests.
- `.planning/STATE.md` and `.planning/ROADMAP.md` do not exist. Do not create or update them.
- `stop.sh` does **not** currently set `-e` (only `start.sh` does). The hook is still written in a
  `set -e`-safe form so it stays correct if `set -e` is added later.
</context>

<tasks>

<task type="tracer">
  <name>Task 1: scripts/backup.sh — one full generation, end to end</name>
  <files>scripts/backup.sh, .gitignore</files>
  <precondition>Container `api-capture-db` is running and healthy (`docker ps` shows it Up); if not, `docker compose up -d` first — the verify step dumps the live DB.</precondition>
  <action>
Create `scripts/backup.sh` and `chmod +x` it. This is the tracer: it must walk the whole path —
guard, dump, tar, manifest, publish, prune — for one real generation, not a layer of it.

Header and style: copy the shape of `start.sh`. `#!/bin/bash`, `set -e`, the same `GREEN`/`BLUE`/`RED`/`NC`
color variables (declare only the ones used), and `PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"` —
note the `/..` because the script sits in `scripts/`, one level below the root that `start.sh` computes.
Do not use `readlink -f`; it does not exist on macOS.

Config block, following the repo's `.env` convention: source `$PROJECT_ROOT/.env` if it exists (use
`set -a` / `. "$PROJECT_ROOT/.env"` / `set +a` so the values export without parsing gymnastics), then
resolve `DB_NAME="${DB_NAME:-api_capture}"`, `DB_USER="${DB_USER:-capture}"`,
`DB_PASSWORD="${DB_PASSWORD:-capture_dev}"`, `DB_CONTAINER="${DB_CONTAINER:-api-capture-db}"`,
`BACKUP_KEEP="${BACKUP_KEEP:-5}"`, `BACKUPS_DIR="$PROJECT_ROOT/backups"`. `DB_CONTAINER` is a new
variable this script introduces — it exists so the container name is not welded in, and Task 3 uses it
to prove the shutdown survives a failing backup.

Validate `BACKUP_KEEP` is a positive integer (match it against `^[1-9][0-9]*$`) and abort with a clear
message otherwise. This guard is load-bearing: `BACKUP_KEEP` feeds the only `rm -rf` in the repo.

Container guard: check `docker inspect -f '{{.State.Running}}' "$DB_CONTAINER"` returns `true`, then
that `docker exec "$DB_CONTAINER" pg_isready -U "$DB_USER" -d "$DB_NAME"` succeeds. On either failure,
print a red actionable line naming the container and telling the user to run `docker compose up -d`,
then exit 1. Do not attempt a host-side `pg_dump` fallback — the host has no matching client binaries
and the README's documented `DB_PORT` (5433) does not even match docker-compose (5435), so a host path
would silently target the wrong thing.

Generation directory: `TS="$(date +%Y-%m-%d-%H%M%S)"`. Build into a staging directory
`$BACKUPS_DIR/.tmp-$TS` and only `mv` it to `$BACKUPS_DIR/$TS` once every step has succeeded, so a
half-written generation is never visible to `restore.sh`. The leading dot keeps staging directories
outside the generation-name regex used for listing and pruning. Install a `trap` on EXIT that removes
the staging directory if it still exists. If `$BACKUPS_DIR/$TS` already exists (two runs inside one
second), abort with a clear message rather than merging into it.

Dump: `docker exec -e PGPASSWORD="$DB_PASSWORD" "$DB_CONTAINER" pg_dump -Fc -U "$DB_USER" -d "$DB_NAME" > "$STAGING/db.dump"`.
Pass the password through `docker exec -e` — never as a command-line argument, and never echo it.

Payload snapshot: collect into a bash array only the paths that actually exist (`data/bodies`,
`data/auth`), and if the array is non-empty run
`COPYFILE_DISABLE=1 tar -czf "$STAGING/data.tar.gz" -C "$PROJECT_ROOT" "${paths[@]}"`.
`COPYFILE_DISABLE=1` stops macOS bsdtar from scattering AppleDouble entries through the archive.
Paths are relative to `-C "$PROJECT_ROOT"` so extraction in `restore.sh` is a plain `-C "$PROJECT_ROOT"`
with no path rewriting. If neither directory exists, still write an (empty-payload) generation and say
so on stdout — a DB-only generation is better than no generation.

Manifest: write `$STAGING/manifest.txt` with `generated_at`, `db_name`, `db_user`, `container`,
the postgres version (`docker exec "$DB_CONTAINER" postgres --version`), the byte sizes of `db.dump`
and `data.tar.gz`, the file count under `data/bodies`, and a per-table row-count block. Get exact
counts schema-agnostically with a single psql call using the `query_to_xml` idiom:
`SELECT relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text::bigint FROM pg_stat_user_tables ORDER BY relname;`
run through `psql -At -F' '`. Do not write the password into the manifest. Also record the line
explaining that `db.dump` is custom-format and internally compressed and therefore deliberately not
gzipped, so the asymmetry with `data.tar.gz` reads as intentional.

Publish, then prune: after the `mv`, list generations with
`ls -1 "$BACKUPS_DIR" | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$' | sort` into a bash array
(read it with a `while IFS= read -r` loop over a process substitution — macOS ships bash 3.2, so no
`mapfile`). If the count exceeds `BACKUP_KEEP`, `rm -rf` the oldest entries from the front of the
sorted array, echoing each removal. The removal target must be built as `"$BACKUPS_DIR/$name"` where
`$name` came out of that regex-filtered listing and is non-empty — never from user input, never from
an unvalidated variable.

Close with the `start.sh`-style success echo: the generation path, its total size, and the number of
generations retained.

Finally, add `backups/` to `.gitignore`. The dumps contain captured `Authorization` headers and saved
browser auth state; this must land in the same commit as the script that starts producing them.
  </action>
  <verify>
    <automated>cd "$(git rev-parse --show-toplevel)" && bash -n scripts/backup.sh && test -x scripts/backup.sh && git check-ignore -q backups/ && for i in 1 2 3; do BACKUP_KEEP=2 ./scripts/backup.sh >/dev/null || exit 1; sleep 1; done && G=$(ls -1 backups | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$' | sort | tail -1) && test -s "backups/$G/db.dump" && test -s "backups/$G/data.tar.gz" && test -s "backups/$G/manifest.txt" && tar -tzf "backups/$G/data.tar.gz" | grep -q '^data/bodies/' && test "$(ls -1 backups | grep -cE '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$')" = "2" && test -z "$(ls -1d backups/.tmp-* 2>/dev/null)" && echo BACKUP_OK</automated>
  </verify>
  <done>Three consecutive runs with `BACKUP_KEEP=2` leave exactly 2 generations; the newest holds a non-empty `db.dump`, a `data.tar.gz` whose entries are rooted at `data/bodies/`, and a `manifest.txt`; no `.tmp-*` staging directory is left behind; `backups/` is git-ignored.</done>
</task>

<task type="auto">
  <name>Task 2: scripts/restore.sh — round-trip a generation back into the live DB</name>
  <files>scripts/restore.sh</files>
  <precondition>At least one generation exists under `backups/` (Task 1 created three) and `api-capture-db` is running — the verify step restores into the live DB.</precondition>
  <action>
Create `scripts/restore.sh` and `chmod +x` it. Same header, colors, `set -e`, and `PROJECT_ROOT`
derivation as `scripts/backup.sh`; same `.env` sourcing and the same `DB_NAME`/`DB_USER`/`DB_PASSWORD`/
`DB_CONTAINER`/`BACKUPS_DIR` resolution. Same container guard, same actionable error.

Argument parsing: `./scripts/restore.sh [GENERATION] [--yes|-y]`, order-insensitive — loop over `"$@"`,
treat `--yes` and `-y` as the confirmation opt-out, treat `--help`/`-h` as usage-and-exit-0, and treat
the first remaining bare word as the generation name. An unrecognised `-`-prefixed flag is a usage
error, exit 2.

Generation resolution, in one helper that lists with the same
`^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$` regex and `sort` that `backup.sh` prunes with:
- no generations at all -> red error saying `backups/` holds no generation and to run
  `./scripts/backup.sh` first, exit 1;
- no argument -> the last entry of the sorted list (newest), and echo which one was auto-selected so
  the user sees what is about to be restored;
- an argument naming a directory that is not in that list -> print `Unknown generation: {arg}`, then
  print the available generations one per line with their manifest `generated_at` line beside them if
  readable, exit 1. Strip any trailing slash off the argument first so shell tab-completion
  (`backups/2026-08-26-153000/`) resolves instead of failing, and accept the `backups/`-prefixed form.

Validate the resolved generation before touching anything: `db.dump` must exist and be non-empty.
If `data.tar.gz` is absent, warn that this generation is DB-only and continue.

Confirmation, unless `--yes`/`-y` was passed: print exactly what will happen — the generation name,
its `generated_at` and row-count block from the manifest, the target database, and that the current
contents of `data/bodies` and `data/auth` will be moved aside. Then `read -r -p` requiring the literal
word `yes`; anything else aborts with exit 1 and no changes. Guard the prompt on `[ -t 0 ]`: if stdin
is not a TTY and `--yes` was not given, refuse with a message telling the user to pass `--yes`, rather
than silently reading EOF as consent.

Payload restore, with a rollback net — this whole task exists because data was lost once already.
For each of `data/bodies` and `data/auth` that currently exists, `mv` it to
`data/{dir}.pre-restore-{TS}` (same `date +%Y-%m-%d-%H%M%S` stamp). Then
`tar -xzf "$GEN/data.tar.gz" -C "$PROJECT_ROOT"`. At the end, tell the user where the displaced
directories went and give them the one `rm -rf` line that deletes them once they are satisfied. Do not
delete them automatically.

Database restore:
`docker exec -i -e PGPASSWORD="$DB_PASSWORD" "$DB_CONTAINER" pg_restore --clean --if-exists --no-owner -U "$DB_USER" -d "$DB_NAME" < "$GEN/db.dump"`,
with combined output captured to a temp log. Do not pass `--exit-on-error`: `--clean` legitimately
produces drop-time noise, and aborting halfway is worse than finishing. Instead treat the temp log as
evidence — if `pg_restore` exits non-zero, or the log contains `errors ignored on restore`, print the
log and mark the run as degraded. Create the temp log with the BSD-safe form
`mktemp -t apicapture-restore` (BSD `mktemp -t` requires the template argument) and remove it in a trap.

Post-restore proof, always printed: re-run the same `query_to_xml` per-table row-count query
`backup.sh` uses for its manifest, print the counts, and print the manifest's recorded counts beside
them so a mismatch is visible at a glance. Exit non-zero if the restore was marked degraded, so a
caller in a script can tell.
  </action>
  <verify>
    <automated>cd "$(git rev-parse --show-toplevel)" && bash -n scripts/restore.sh && test -x scripts/restore.sh && PW="${DB_PASSWORD:-capture_dev}" && docker exec -e PGPASSWORD="$PW" api-capture-db psql -U capture -d api_capture -q -c "INSERT INTO projects (name, base_url) VALUES ('restore-roundtrip-marker','http://example.test')" && ./scripts/backup.sh >/dev/null && docker exec -e PGPASSWORD="$PW" api-capture-db psql -U capture -d api_capture -q -c "DELETE FROM projects WHERE name='restore-roundtrip-marker'" && test "$(docker exec -e PGPASSWORD="$PW" api-capture-db psql -U capture -d api_capture -At -c "SELECT count(*) FROM projects WHERE name='restore-roundtrip-marker'")" = "0" && ./scripts/restore.sh --yes >/dev/null && test "$(docker exec -e PGPASSWORD="$PW" api-capture-db psql -U capture -d api_capture -At -c "SELECT count(*) FROM projects WHERE name='restore-roundtrip-marker'")" = "1" && test -d data/bodies && ./scripts/restore.sh 9999-99-99-999999 2>&1 | grep -q 'Unknown generation' && ! ./scripts/restore.sh 9999-99-99-999999 >/dev/null 2>&1 && docker exec -e PGPASSWORD="$PW" api-capture-db psql -U capture -d api_capture -q -c "DELETE FROM projects WHERE name='restore-roundtrip-marker'" && rm -rf data/bodies.pre-restore-* data/auth.pre-restore-* && echo RESTORE_OK</automated>
  </verify>
  <done>A marker row inserted before a backup and deleted afterwards is present again after `./scripts/restore.sh --yes`; `data/bodies` exists after the restore; an unknown generation argument prints `Unknown generation` along with the available list and exits non-zero; the marker row and the `*.pre-restore-*` directories are cleaned up by the verify run.</done>
</task>

<task type="auto">
  <name>Task 3: stop.sh backup hook + README documentation</name>
  <files>stop.sh, README.md</files>
  <precondition>`api-capture-db` is running — the hook test produces a real generation. Note the verify step below will stop the backend/frontend dev servers if they are running; restart with `./start.sh` afterwards if needed.</precondition>
  <action>
Insert a new numbered section into `stop.sh` between the port-freeing loop (current section `2b`,
ends line 50) and `# 3. Stop PostgreSQL` (line 52), so the backup runs while the container is still up.
Renumber the PostgreSQL section to `4` to keep the existing numbering honest, and title the new one
`# 3. Backup database`.

The block: if `SKIP_BACKUP` equals `1`, echo a blue line saying the backup was skipped and why, and
fall through. Otherwise echo a blue "Backing up database..." line and invoke
`"$PROJECT_ROOT/scripts/backup.sh"` as the condition of an `if`, printing the existing green `✓` style
on success and a red warning naming the failure on the else branch — a warning that explicitly says
the shutdown is continuing anyway. Note `stop.sh` already declares `RED` at line 6 but never uses it;
this is its first real use, so do not add a duplicate declaration.

Two things make the failure tolerant, and both matter. Putting the call in an `if` condition is what
exempts it from `set -e` — `stop.sh` does not currently set `-e` (only `start.sh` does), but writing it
this way means the hook stays correct if `-e` is ever added, which a plain `cmd || echo` at statement
level would not reliably guarantee for the whole block. And the else branch must not `exit` — control
has to reach `docker compose down`.

Also guard on the script being present and executable (`[ -x "$PROJECT_ROOT/scripts/backup.sh" ]`) so a
fresh checkout without the executable bit degrades to a warning instead of a hard failure.

Then README.md, matching its existing Japanese and table style:
- add `BACKUP_KEEP` (default `5`, 保持する世代数) and `DB_CONTAINER` (default `api-capture-db`,
  PostgreSQL コンテナ名) rows to the 環境変数 table, plus `SKIP_BACKUP` (`1` で stop.sh のバックアップを
  スキップ);
- add a `## バックアップ / リストア` section immediately after that table and before `## ポート一覧`,
  covering: the `backups/YYYY-MM-DD-HHMMSS/` layout and the three files in it, why `db.dump` is not
  gzipped a second time while `data.tar.gz` is, that `./stop.sh` takes a backup automatically and that
  a failed backup does not block shutdown, the retention default, the `./scripts/restore.sh [世代] [--yes]`
  usage including that omitting the argument picks the newest, and a one-line warning that `backups/`
  contains dumps of captured `Authorization` headers and saved auth state and is therefore gitignored
  and must not be committed or shared.
  </action>
  <verify>
    <automated>cd "$(git rev-parse --show-toplevel)" && bash -n stop.sh && B=$(grep -n 'scripts/backup.sh' stop.sh | head -1 | cut -d: -f1) && D=$(grep -n 'docker compose down' stop.sh | head -1 | cut -d: -f1) && test "$B" -lt "$D" && grep -q 'BACKUP_KEEP' README.md && grep -q 'SKIP_BACKUP' README.md && sed 's/^docker compose down$/echo "[test] docker compose down suppressed"/' stop.sh > /tmp/stop-hook-test.sh && N0=$(ls -1 backups | grep -cE '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$') && bash /tmp/stop-hook-test.sh >/dev/null && N1=$(ls -1 backups | grep -cE '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$') && test "$N1" -gt "$N0" -o "$N1" = "5" && SKIP_BACKUP=1 bash /tmp/stop-hook-test.sh >/dev/null && N2=$(ls -1 backups | grep -cE '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$') && test "$N2" = "$N1" && DB_CONTAINER=no-such-container bash /tmp/stop-hook-test.sh > /tmp/stop-hook-fail.log 2>&1 && grep -q 'docker compose down suppressed' /tmp/stop-hook-fail.log && rm -f /tmp/stop-hook-test.sh /tmp/stop-hook-fail.log && echo HOOK_OK</automated>
  </verify>
  <done>`scripts/backup.sh` is invoked on an earlier line than `docker compose down`; a normal run of the (compose-suppressed) stop script adds a generation; `SKIP_BACKUP=1` adds none; a run with `DB_CONTAINER` pointed at a nonexistent container still reaches the `docker compose down` step and exits 0; README documents `BACKUP_KEEP`, `DB_CONTAINER`, `SKIP_BACKUP` and the backup/restore workflow.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| host shell -> postgres container | `docker exec` carries the DB password and receives dump bytes; the host has no matching client binaries so this is the only path |
| backup artifacts -> git / filesystem | dumps and payload archives land in the working tree, one `git add -A` away from being committed |
| CLI argument -> `rm -rf` / `pg_restore --clean` | user-supplied generation names and `BACKUP_KEEP` reach destructive operations |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-lrt-01 | Information Disclosure | `backups/` generations | high | mitigate | Dumps contain captured `Authorization` headers and saved browser auth state. `backups/` added to `.gitignore` in the same task that creates the first generation (Task 1); README states the artifacts must not be committed or shared. |
| T-lrt-02 | Information Disclosure | password handling in both scripts | medium | mitigate | `DB_PASSWORD` reaches postgres only via `docker exec -e PGPASSWORD` (container env), never as a host-process argv visible in `ps`, never echoed, never written into `manifest.txt`. Default sourced from `.env` per the repo convention rather than a fresh hardcoded literal. |
| T-lrt-03 | Denial of Service (data destruction) | retention prune in `backup.sh` | high | mitigate | The prune loop is the only `rm -rf` in the repo. It deletes only names produced by the `^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}$` filter over `$BACKUPS_DIR`, `BACKUP_KEEP` is validated as a positive integer before use, and the target is composed as `"$BACKUPS_DIR/$name"` with `$name` never empty and never user-supplied. |
| T-lrt-04 | Denial of Service (data destruction) | `restore.sh` overwriting live state | high | mitigate | Interactive confirmation requiring the literal word `yes`; `--yes`/`-y` is the only bypass; non-TTY stdin without `--yes` refuses rather than treating EOF as consent; existing `data/bodies` and `data/auth` are renamed to `*.pre-restore-<TS>` instead of deleted, and the script reports where they went. |
| T-lrt-05 | Tampering | partially written generation | medium | mitigate | `backup.sh` stages into `backups/.tmp-<TS>` and atomically `mv`s into place only after every step succeeds; an EXIT trap removes the staging directory on failure; the leading dot keeps staging out of the listing regex, so `restore.sh` can never select a half-written generation. |
| T-lrt-06 | Denial of Service | backup failure blocking shutdown | medium | mitigate | The `stop.sh` hook calls `backup.sh` as an `if` condition (exempt from `set -e`), the failure branch warns without `exit`, and Task 3's verify proves `docker compose down` is still reached with `DB_CONTAINER` pointed at a nonexistent container. |
| T-lrt-07 | Tampering | restore silently succeeding on a bad dump | low | accept | `pg_restore` runs without `--exit-on-error` so `--clean` noise cannot abort a partial restore mid-way. Accepted because the alternative (aborting halfway) leaves worse state; compensated by capturing the log, flagging `errors ignored on restore`, printing post-restore row counts next to the manifest's recorded counts, and exiting non-zero when degraded. |

No package-manager installs (npm/pip/cargo) occur in this plan — these are three POSIX shell scripts
using only tooling already present (`docker`, `tar`, `gzip`, `date`) — so no `T-*-SC` supply-chain row
and no package-legitimacy checkpoint applies.
</threat_model>

<verification>
1. `bash -n` passes on `scripts/backup.sh`, `scripts/restore.sh`, and `stop.sh`.
2. Both new scripts are executable (`test -x`).
3. `git check-ignore -q backups/` succeeds; `git status --porcelain` shows no `backups/` entries.
4. Three `BACKUP_KEEP=2` backup runs leave exactly 2 generations, each complete, with no `.tmp-*` residue.
5. Marker-row round trip: insert -> backup -> delete -> `restore.sh --yes` -> row is back.
6. `restore.sh {bogus}` prints `Unknown generation`, lists the real ones, exits non-zero.
7. The compose-suppressed copy of `stop.sh` adds a generation on a normal run, adds none under
   `SKIP_BACKUP=1`, and still reaches the compose-down step when the backup fails.
8. `git status` after the verify runs shows only the five intended files changed — no leftover marker
   rows, `*.pre-restore-*` directories, or `/tmp` scratch files.
</verification>

<success_criteria>
- `scripts/backup.sh` and `scripts/restore.sh` exist, are executable, and are committed.
- A backup generation is a self-contained restore unit: DB dump plus the `data/bodies` and `data/auth`
  payloads that give the dump meaning.
- Retention keeps the newest `BACKUP_KEEP` generations (default 5, env-overridable) and prunes the rest.
- `./stop.sh` backs up automatically, honours `SKIP_BACKUP=1`, and never lets a backup failure prevent
  or fail the shutdown.
- `./scripts/restore.sh` restores the newest generation by default, refuses to run destructively
  without confirmation or `--yes`, and lists generations when handed one it does not recognise.
- `backups/` is gitignored and README documents the layout, the env knobs, and the sensitivity of the
  artifacts.
</success_criteria>

<output>
Create `.planning/quick/260826-lrt-add-db-backup-and-restore-scripts/260826-lrt-SUMMARY.md` when done.
</output>
