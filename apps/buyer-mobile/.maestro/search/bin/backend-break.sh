#!/usr/bin/env bash
# Run search E2E flows across a controlled backend outage.
#
#   bin/backend-break.sh <destroy|hold> "<phase1 flows>" "<phase2 flows>" "<phase3 flows>"
#
#   phase1  healthy backend — setup / sign-in flows
#   phase2  monolith stopped, fake-backend.mjs answers only /health,
#           /auth/dev-login and /cart (runner preflight + fixtures pass);
#           every other request is destroyed (destroy) or held (hold)
#   phase3  real backend restored — recovery assertions
#
# Locking: the shared /tmp/faltu-e2e.lock is acquired before phase 1 and
# released only after the backend is restored, so other agents queue on the
# lock for the entire run (they must not navigate the app between our setup
# and the broken-backend phases). While we hold it, the runner's own flock is
# redirected to a private lock file (otherwise the runner would block on a
# lock its parent owns → deadlock).
#
# Exit code: the worst phase rc (2 = environment, 1 = flow failure, 0 = pass).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"
cd "$ROOT"

MODE="${1:-}"
P1="${2:-}"
P2="${3:-}"
P4="${4:-}"
case "$MODE" in destroy|hold) ;; *) echo "usage: backend-break.sh <destroy|hold> \"<p1>\" \"<p2>\" \"<p3>\"" >&2; exit 64;; esac
[ -n "$P2" ] || { echo "phase2 (broken-backend flows) required" >&2; exit 64; }

FAKE_LOG="$(mktemp /tmp/faltu-fake-backend.XXXXXX.log)"
FAKE_PID=""
RESTORED=0

# keep-stack's docker-restore block would resurrect monolith mid-outage
# (same fix as home/run-error-recovery.sh, 2026-10-01). Marker honours the
# deliberate window; removed once the real backend is healthy again.
KEEP_DOCKER_FLAG="${FALTU_E2E_LOG_DIR:-$HOME/.cache/faltu-e2e}/docker-restore.disabled"
mkdir -p "$(dirname "$KEEP_DOCKER_FLAG")"

restore_backend() {
  [ "$RESTORED" = 1 ] && return 0
  RESTORED=1
  if [ -n "$FAKE_PID" ]; then
    kill "$FAKE_PID" 2>/dev/null || true
    wait "$FAKE_PID" 2>/dev/null || true
  fi
  docker compose -f "$ROOT/docker-compose.yml" start monolith >/dev/null 2>&1 || true
  for _ in $(seq 1 60); do
    curl -sf http://localhost:3000/health >/dev/null 2>&1 && break
    sleep 1
  done
  curl -sf http://localhost:3000/health >/dev/null 2>&1 || echo "WARNING: backend still unhealthy after restore" >&2
  rm -f "$KEEP_DOCKER_FLAG"
}
trap 'restore_backend' EXIT INT TERM

run_phase() {
  local rc=0
  # shellcheck disable=SC2086
  scripts/e2e-buyer.sh $1 || rc=$?
  return "$rc"
}

# --- serialize: hold the shared lock for the WHOLE run (phase1 .. restore),
# so other agents cannot navigate the app between our setup phase and the
# broken-backend phases. The runner's own flock is redirected to a private
# lock file for every phase (otherwise it would block on a lock its parent
# owns → deadlock).
exec 7>/tmp/faltu-e2e.lock
flock -x 7
export E2E_LOCK=/tmp/faltu-e2e-search.lock

# --- phase 1: healthy -------------------------------------------------------
RC=0
if [ -n "$P1" ]; then run_phase "$P1" || RC=$?; fi
if [ "$RC" -ne 0 ]; then exit "$RC"; fi

# --- break window: backend swapped (lock already held) ---------------------
# Resolve the exact effective Compose env used by the monolith. The fake
# backend mints a fixture JWT during the outage; the restored monolith must
# verify it with the same local-only key. Keep the value out of logs/files.
OTP_HMAC_SECRET="$(docker compose -f "$ROOT/docker-compose.yml" config --format json | node -e '
let raw = "";
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try {
    const config = JSON.parse(raw);
    const env = config.services?.monolith?.environment ?? {};
    const value = Array.isArray(env)
      ? env.find((entry) => entry.startsWith("OTP_HMAC_SECRET="))?.slice("OTP_HMAC_SECRET=".length)
      : env.OTP_HMAC_SECRET;
    if (typeof value !== "string" || value.length < 32) process.exit(2);
    process.stdout.write(value);
  } catch {
    process.exit(2);
  }
});
')" || { echo "cannot resolve monolith OTP_HMAC_SECRET from Compose config" >&2; exit 2; }
[ "${#OTP_HMAC_SECRET}" -ge 32 ] || { echo "resolved OTP_HMAC_SECRET is too short" >&2; exit 2; }

touch "$KEEP_DOCKER_FLAG"
docker compose -f "$ROOT/docker-compose.yml" stop monolith >/dev/null
OTP_HMAC_SECRET="$OTP_HMAC_SECRET" node "$ROOT/apps/buyer-mobile/.maestro/search/bin/fake-backend.mjs" "$MODE" >"$FAKE_LOG" 2>&1 &
unset OTP_HMAC_SECRET
FAKE_PID=$!
sleep 1
kill -0 "$FAKE_PID" 2>/dev/null || { echo "fake-backend failed to start:" >&2; cat "$FAKE_LOG" >&2; exit 2; }

run_phase "$P2" || RC=$?

restore_backend

# --- phase 3: restored ------------------------------------------------------
# Lock (shared fd7 + private E2E_LOCK) is still held: another agent's flow
# running between the restore and our phase-3 would navigate away from the
# error screen the recovery assertions depend on. Released only at the end.
if [ "$RC" -eq 0 ] && [ -n "$P4" ]; then run_phase "$P4" || RC=$?; fi

unset E2E_LOCK
exec 7>&-

echo "backend-break done mode=$MODE rc=$RC (fake log: $FAKE_LOG)"
exit "$RC"
