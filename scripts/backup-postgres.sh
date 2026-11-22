#!/usr/bin/env bash
# Fail-closed PostgreSQL + optional local uploaded-file backup.
# BACKUP_UPLOAD_CMD receives each artifact path as positional argument $1.
# UPLOAD_DIR optionally archives regular files only; this is not a transactionally
# consistent snapshot with PostgreSQL or Redis metadata. Symlinks/special files excluded.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-}"
BACKUP_UPLOAD_CMD="${BACKUP_UPLOAD_CMD:-}"
UPLOAD_DIR="${UPLOAD_DIR:-}"
AGE_RECIPIENTS="${AGE_RECIPIENTS:-}"
if [ -z "$BACKUP_DIR" ] && [ -z "$BACKUP_UPLOAD_CMD" ]; then
  echo "refusing to run: set BACKUP_DIR and/or BACKUP_UPLOAD_CMD — no destination is assumed" >&2
  exit 2
fi
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP="${BACKUP_KEEP:-7}"
if ! [[ "$KEEP" =~ ^[1-9][0-9]*$ ]]; then
  echo "refusing to run: BACKUP_KEEP must be a positive integer" >&2
  exit 2
fi
if [ -n "$AGE_RECIPIENTS" ] && ! command -v age >/dev/null 2>&1; then
  echo "refusing to run: AGE_RECIPIENTS is set but age is not installed" >&2
  exit 2
fi

if [ -n "$UPLOAD_DIR" ] && [ ! -d "$UPLOAD_DIR" ]; then
  echo "refusing to run: UPLOAD_DIR is configured but is not a directory" >&2
  exit 4
fi

mkdir -p "$BACKUP_DIR"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd -P)"
if [ -n "$UPLOAD_DIR" ]; then
  UPLOAD_DIR="$(cd "$UPLOAD_DIR" && pwd -P)"
  if [ "$BACKUP_DIR" = "$UPLOAD_DIR" ]; then
    echo "refusing to run: BACKUP_DIR and UPLOAD_DIR must be different directories" >&2
    exit 4
  fi
  case "$BACKUP_DIR/" in
    "$UPLOAD_DIR/"*)
      echo "refusing to run: BACKUP_DIR must not be inside UPLOAD_DIR" >&2
      exit 4
      ;;
  esac
  case "$UPLOAD_DIR/" in
    "$BACKUP_DIR/"*)
      echo "refusing to run: UPLOAD_DIR must not be inside BACKUP_DIR" >&2
      exit 4
      ;;
  esac
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP="$BACKUP_DIR/faltu-$STAMP.dump"
# Do not log DATABASE_URL: it can contain database credentials.
echo "[backup] creating consistent PostgreSQL dump -> $DUMP"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$DUMP"
pg_restore --list "$DUMP" >/dev/null

if [ -n "$AGE_RECIPIENTS" ]; then
  age -r "$AGE_RECIPIENTS" -o "$DUMP.age" "$DUMP"
  rm -f "$DUMP"
  DUMP="$DUMP.age"
  echo "[backup] PostgreSQL dump encrypted with age"
fi
DUMP_CHECKSUM="$(sha256sum "$DUMP" | cut -d' ' -f1)"

UPLOAD_ARCHIVE=""
UPLOAD_CHECKSUM=""
if [ -n "$UPLOAD_DIR" ]; then
  if find "$UPLOAD_DIR" -xdev -type f -print -quit | grep -q .; then
    UPLOAD_ARCHIVE="$BACKUP_DIR/faltu-uploads-$STAMP.tar.gz"
    echo "[backup] archiving regular files from UPLOAD_DIR -> $UPLOAD_ARCHIVE"
    (
      cd "$UPLOAD_DIR"
      find . -xdev -type f -print0 |
        tar --create --gzip --file="$UPLOAD_ARCHIVE" --null --files-from=-
    )
    tar --list --gzip --file="$UPLOAD_ARCHIVE" >/dev/null
    if [ -n "$AGE_RECIPIENTS" ]; then
      age -r "$AGE_RECIPIENTS" -o "$UPLOAD_ARCHIVE.age" "$UPLOAD_ARCHIVE"
      rm -f "$UPLOAD_ARCHIVE"
      UPLOAD_ARCHIVE="$UPLOAD_ARCHIVE.age"
      echo "[backup] uploaded-file archive encrypted with age"
    fi
    UPLOAD_CHECKSUM="$(sha256sum "$UPLOAD_ARCHIVE" | cut -d' ' -f1)"
  else
    echo "[backup] UPLOAD_DIR contains no regular files; no image archive created"
  fi
else
  echo "[backup] UPLOAD_DIR not set; uploaded image/evidence bytes are NOT included"
fi

upload_artifact() {
  local artifact="$1"
  if [ -n "$BACKUP_UPLOAD_CMD" ]; then
    echo "[backup] uploading $(basename "$artifact") via BACKUP_UPLOAD_CMD"
    # A fixed $0 makes the artifact path reliably command $1, not $0.
    # The owner command must target a directory/prefix, not one fixed object key.
    sh -c "$BACKUP_UPLOAD_CMD" backup-upload "$artifact"
  fi
}
upload_artifact "$DUMP"
if [ -n "$UPLOAD_ARCHIVE" ]; then upload_artifact "$UPLOAD_ARCHIVE"; fi

ls -1t "$BACKUP_DIR"/faltu-*.dump* 2>/dev/null |
  tail -n +$((KEEP + 1)) |
  while IFS= read -r old; do echo "[backup] pruning old database dump $old"; rm -f "$old"; done
if compgen -G "$BACKUP_DIR/faltu-uploads-*.tar.gz*" >/dev/null; then
  ls -1t "$BACKUP_DIR"/faltu-uploads-*.tar.gz* |
    tail -n +$((KEEP + 1)) |
    while IFS= read -r old; do
      echo "[backup] pruning old uploaded-file archive $old"
      rm -f "$old"
    done
fi

printf '{"file":"%s","bytes":%s,"sha256":"%s","at":"%s","keep":%s}\n' \
  "$DUMP" "$(stat -c%s "$DUMP")" "$DUMP_CHECKSUM" \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$KEEP"
if [ -n "$UPLOAD_ARCHIVE" ]; then
  printf '{"uploads_file":"%s","bytes":%s,"sha256":"%s"}\n' \
    "$UPLOAD_ARCHIVE" "$(stat -c%s "$UPLOAD_ARCHIVE")" "$UPLOAD_CHECKSUM"
fi
