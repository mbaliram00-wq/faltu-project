#!/usr/bin/env bash
# Home offline/recovery pairs — the ONLY way to run them (backend gets pulled).
#
#   apps/buyer-mobile/.maestro/home/run-error-recovery.sh
#
# Legs (backend stopped twice, restarted twice, short windows):
#   1. stop monolith → home-error.yaml      (cold load → offline empty state;
#      e2e-buyer.sh pointed at a health stub on :3999 so preflight/fixtures pass)
#   2. start monolith → home-recovery.yaml  (same process, Retry with backend up)
#   3. stop monolith → home-refresh-error.yaml   (warm pull-to-refresh fails cleanly)
#   4. start monolith → home-refresh-recovery.yaml (warm refresh recovers)
#
# The lock-wait before each stop keeps other agents' in-flight runs from losing
# their backend mid-flow; a tiny race to the lock after our run ends can still
# cost them a preflight exit 2 — acceptable and cheap.
set -uo pipefail

# home/ → .maestro/ → buyer-mobile/ → apps/ → repo root (4 ups)
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT"

STUB_PID=""
MONO_DOWN=0
RC=0

# keep-stack must stay ON (the emulator dies of OOM on this box and only it
# brings it back), but its docker-restore block would undo the outage these
# legs need — it fired 7s after the stop on 2026-10-01. Drop the marker it
# honours instead of pausing the whole watchdog.
KEEP_DOCKER_FLAG="${FALTU_E2E_LOG_DIR:-$HOME/.cache/faltu-e2e}/docker-restore.disabled"
mkdir -p "$(dirname "$KEEP_DOCKER_FLAG")"
touch "$KEEP_DOCKER_FLAG"

cleanup() {
  [ -n "$STUB_PID" ] && kill "$STUB_PID" 2>/dev/null
  [ "$MONO_DOWN" = 1 ] && docker compose start monolith >/dev/null 2>&1
  rm -f "$KEEP_DOCKER_FLAG"
}
trap cleanup EXIT

wait_health() {
  echo "waiting for monolith /health..."
  for _ in $(seq 1 60); do
    curl -sf http://localhost:3000/health >/dev/null && return 0
    sleep 1
  done
  return 1
}

wait_lock() {
  echo "waiting for E2E lock before pulling the backend..."
  while fuser /tmp/faltu-e2e.lock >/dev/null 2>&1; do sleep 2; done
}

node apps/buyer-mobile/.maestro/home/offline-api-stub.mjs &
STUB_PID=$!

# --- leg 1+2: cold offline state, then Retry recovery ------------------------
wait_lock
docker compose stop monolith >/dev/null && MONO_DOWN=1
API_URL="http://localhost:3999" scripts/e2e-buyer.sh \
  apps/buyer-mobile/.maestro/home/home-error.yaml || RC=$?

docker compose start monolith >/dev/null && MONO_DOWN=0
wait_health || { echo "monolith did not come back (after leg 1)" >&2; exit 2; }
scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/home/home-recovery.yaml || RC=$?

# --- leg 3+4: warm pull-to-refresh failure, then refresh recovery ------------
wait_lock
docker compose stop monolith >/dev/null && MONO_DOWN=1
API_URL="http://localhost:3999" scripts/e2e-buyer.sh \
  apps/buyer-mobile/.maestro/home/home-refresh-error.yaml || RC=$?

docker compose start monolith >/dev/null && MONO_DOWN=0
wait_health || { echo "monolith did not come back (after leg 3)" >&2; exit 2; }
scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/home/home-refresh-recovery.yaml || RC=$?

exit "$RC"
