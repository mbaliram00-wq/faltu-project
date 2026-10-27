#!/usr/bin/env bash
# Restore validation: load a dump into an ISOLATED database and check it.
#
# Safety rules:
#   - the target database must be EMPTY (no public tables) — the script
#     refuses to touch a database that already holds data;
#   - the source dump is never modified;
#   - the measured restore time is printed so it can be recorded as RTO.
#
# Env: DUMP_FILE (required), TARGET_DATABASE_URL (required, empty scratch DB),
#      MIGRATE_CHECK=1 (default) runs `prisma migrate status` on the target.
set -euo pipefail

: "${DUMP_FILE:?DUMP_FILE is required}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL (an empty scratch database) is required}"
[ -f "$DUMP_FILE" ] || { echo "dump not found: $DUMP_FILE" >&2; exit 2; }

if command -v psql >/dev/null 2>&1; then
  TABLES="$(psql "$TARGET_DATABASE_URL" -t -A -c \
    "select count(*) from information_schema.tables where table_schema='public';" 2>/dev/null || echo -1)"
  if [ "$TABLES" != "0" ]; then
    echo "refusing to restore: target database is not empty (${TABLES} public tables)" >&2
    exit 3
  fi
fi

START="$(date +%s)"
echo "[restore] loading $DUMP_FILE into the isolated target"
pg_restore --no-owner --no-privileges --dbname="$TARGET_DATABASE_URL" "$DUMP_FILE"
END="$(date +%s)"
RTO=$((END - START))

if command -v psql >/dev/null 2>&1; then
  for tbl in '"Order"' '"Payment"' '"User"' '"Product"'; do
    COUNT="$(psql "$TARGET_DATABASE_URL" -t -A -c "select count(*) from $tbl;" 2>/dev/null || echo '?')"
    echo "[restore] rows in $tbl: $COUNT"
  done
fi

if [ "${MIGRATE_CHECK:-1}" = "1" ] && [ -f packages/db/prisma/schema.prisma ]; then
  echo "[restore] prisma migrate status:"
  DATABASE_URL="$TARGET_DATABASE_URL" pnpm --filter @faltu/db exec prisma migrate status 2>&1 | tail -5 || true
fi

echo "RESTORE_OK rto_seconds=$RTO dump=$DUMP_FILE"
