#!/usr/bin/env bash
# Fail-closed PostgreSQL backup.
#
# Nothing is baked in: the caller must provide a destination
#   BACKUP_DIR        — local directory for the dump (dev/staging drills)
#   BACKUP_UPLOAD_CMD — owner-provided command that uploads the file to the
#                       authorised object store (e.g. "aws s3 cp --sse aws:kms
#                       ..." or "gsutil cp"). Run with the file as $1.
# The script refuses to run without a destination, never invents one, and
# never touches the source database beyond a read-only consistent dump.
#
# Env: DATABASE_URL (required), BACKUP_DIR, BACKUP_UPLOAD_CMD, BACKUP_KEEP
# (local copies to keep, default 7), AGE_RECIPIENTS (optional client-side
# encryption via age), PGPASSWORD/PGSSLMODE as usual for libpq.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
if [ -z "${BACKUP_DIR:-}" ] && [ -z "${BACKUP_UPLOAD_CMD:-}" ]; then
  echo "refusing to run: set BACKUP_DIR (and/or BACKUP_UPLOAD_CMD) — no destination is assumed" >&2
  exit 2
fi

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP="${BACKUP_KEEP:-7}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP="$BACKUP_DIR/faltu-$STAMP.dump"
mkdir -p "$BACKUP_DIR"

echo "[backup] dumping $DATABASE_URL -> $DUMP"
# One transaction => consistent snapshot; no table locks, no writes blocked.
pg_dump "$DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="$DUMP"

# Never ship an unreadable dump: list it before anything else touches it.
pg_restore --list "$DUMP" >/dev/null
CHECKSUM="$(sha256sum "$DUMP" | cut -d' ' -f1)"

# Optional client-side encryption (storage-side encryption is preferred).
if [ -n "${AGE_RECIPIENTS:-}" ] && command -v age >/dev/null 2>&1; then
  age -r "$AGE_RECIPIENTS" -o "$DUMP.age" "$DUMP"
  rm -f "$DUMP"
  DUMP="$DUMP.age"
  echo "[backup] encrypted with age"
fi

# Owner-provided upload (nothing is invented here).
if [ -n "${BACKUP_UPLOAD_CMD:-}" ]; then
  echo "[backup] uploading via BACKUP_UPLOAD_CMD"
  # shellcheck disable=SC2086
  sh -c "$BACKUP_UPLOAD_CMD" "$DUMP"
fi

# Local rotation — keep the newest KEEP copies.
if [ -n "${BACKUP_DIR:-}" ]; then
  ls -1t "$BACKUP_DIR"/faltu-*.dump* 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
    echo "[backup] pruning old copy $old"
    rm -f "$old"
  done
fi

printf '{"file":"%s","bytes":%s,"sha256":"%s","at":"%s","keep":%s}\n' \
  "$DUMP" "$(stat -c%s "$DUMP")" "$CHECKSUM" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$KEEP"
