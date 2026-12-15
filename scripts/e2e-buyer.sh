#!/usr/bin/env bash
# Buyer-app E2E runner (Maestro). One emulator — flows run serially under a flock.
#
#   scripts/e2e-buyer.sh                         # smoke.yaml (CI default)
#   scripts/e2e-buyer.sh path/to/flow.yaml       # one flow
#   scripts/e2e-buyer.sh a.yaml b.yaml           # sequential; cart reset BETWEEN each
#   scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/auth
#   FLOWS_TAG=smoke scripts/e2e-buyer.sh         # tag filter over .maestro/
#
# Directory expansion skips _*.yaml, shared/ preludes, and orchestrated flows
# (stock / backend-break / hours / pin-clear). Pass those files explicitly
# or use their run-*.sh wrappers.
#
# Exit: 0 all passed; 1 flow failure; 2 preflight/env.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

API="${API_URL:-${E2E_API_BASE:-http://localhost:3000}}"
export API_URL="$API"
E2E_BUYER_ID="${E2E_BUYER_ID:-${EXPO_PUBLIC_E2E_BUYER_ID:-11111111-1111-4111-8111-111111111111}}"
export E2E_BUYER_ID
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="$ROOT/e2e-artifacts/$STAMP"
TAG="${FLOWS_TAG:-}"

fail() { echo "E2E preflight FAIL: $*" >&2; exit 2; }

node scripts/local-test-target-guard.mjs "$API" API_URL || fail "unsafe E2E API target"

# Flows that need a wrapper (backend down, stock patch, hours, pin-clear).
# Only applied when expanding a directory — explicit paths always run.
skip_auto() {
  local f="$1" base
  base="$(basename "$f")"
  [[ "$f" == */shared/* ]] && return 0
  [[ "$base" == _* ]] && return 0
  case "$base" in
    setup.yaml|setup-lite.yaml) return 0 ;;
    08a-slow-loading.yaml|08b-slow-recovery.yaml|09a-offline-error.yaml|09b-offline-recovery.yaml) return 0 ;;
    home-error.yaml|home-recovery.yaml|home-refresh-error.yaml|home-refresh-recovery.yaml) return 0 ;;
    stock-out.yaml|stock-cap.yaml|stock-change-before.yaml|stock-change-after.yaml) return 0 ;;
    duplicate-add.yaml|unavailable.yaml) return 0 ;;
    # grocery: hours / GPS / font fixtures — wrappers only
    buy-again.yaml|location-change.yaml|visual-large.yaml) return 0 ;;
    checkout-no-address.yaml) return 0 ;;
    oos-line.yaml) return 0 ;;
    cod.yaml|orders.yaml|coupon.yaml|coupon-invalid.yaml|upi.yaml|track.yaml|cancel.yaml|restart.yaml|duplicate.yaml) [[ "$f" == */payment/* ]] && return 0; return 1 ;;
    *) return 1 ;;
  esac
}

# --- resolve file list -----------------------------------------------------
if [ $# -gt 0 ]; then
  RAW=("$@")
elif [ -n "$TAG" ]; then
  RAW=("apps/buyer-mobile/.maestro")
else
  RAW=("apps/buyer-mobile/.maestro/smoke.yaml")
fi

FILES=()
for p in "${RAW[@]}"; do
  if [ -d "$p" ]; then
    while IFS= read -r f; do
      skip_auto "$f" && continue
      if [ -n "$TAG" ] && ! grep -qE "^[[:space:]]+- ${TAG}$" "$f"; then continue; fi
      FILES+=("$f")
    done < <(find "$p" -name '*.yaml' | sort)
  elif [ -f "$p" ]; then
    FILES+=("$p")
  else
    fail "not a file or directory: $p"
  fi
done
[ "${#FILES[@]}" -gt 0 ] || fail "no flows to run"

# --- preflight -------------------------------------------------------------
command -v maestro >/dev/null || fail "maestro CLI not on PATH"
# Pin a device when several are attached (physical phone + emulator): bare
# adb errors with 2+ devices, maestro picks arbitrarily. Prefer the emulator.
if [ -z "${E2E_DEVICE:-}" ]; then
  E2E_DEVICE="$(adb devices | awk '/^emulator-/{print $1; exit}')"
fi
if [ -n "$E2E_DEVICE" ]; then
  export ANDROID_SERIAL="$E2E_DEVICE"
  MAESTRO_DEVICE=(--device "$E2E_DEVICE")
  echo "E2E device: $E2E_DEVICE"
else
  MAESTRO_DEVICE=()
fi
ready=0
for _ in $(seq 1 15); do
  [ "$(adb devices | grep -cw device)" -ge 1 ] && ready=1 && break
  sleep 2
done
[ "$ready" = 1 ] || fail "no booted Android device"
curl -sf "$API/health" >/dev/null || fail "backend $API/health not reachable"
curl -sf http://localhost:8081/status >/dev/null || fail "metro :8081 not reachable"
# /status answers 200 even when the JS bundle cannot compile (E15: the run went
# ahead and died at the first screen assert 27s later). Compile the exact bundle
# the device requests and fail closed on any non-200.
# shortcut: lazy=true covers only the entry graph — a lazily imported module
# compiles on first navigation, not here.
BUNDLE_PATH='/.expo/.virtual-metro-entry.bundle?platform=android&dev=true&lazy=true&minify=false&app=app.faltu.buyer&modulesOnly=false&runModule=true&excludeSource=true&sourcePaths=url-server'
BUNDLE_BODY="$(mktemp)"
trap 'rm -f "$BUNDLE_BODY"' EXIT
code="$(curl -sS --max-time "${METRO_BUNDLE_TIMEOUT:-300}" -o "$BUNDLE_BODY" -w '%{http_code}' "http://localhost:8081$BUNDLE_PATH")" \
  || fail "metro bundle preflight: curl failed"
[ "$code" = 200 ] || fail "metro bundle does not compile (HTTP $code): $(tail -c 600 "$BUNDLE_BODY" | tr '\n' ' ')"
adb reverse tcp:3000 tcp:3000 >/dev/null
adb reverse tcp:8081 tcp:8081 >/dev/null
adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
adb shell settings put secure stylus_handwriting_enabled 0 >/dev/null 2>&1 || true

# --- serialize, THEN reset cart (never clear outside the lock) -------------
LOCK="${E2E_LOCK:-/tmp/faltu-e2e.lock}"
exec 9>"$LOCK"
flock -w "${E2E_LOCK_WAIT:-180}" 9 || fail "could not acquire $LOCK in ${E2E_LOCK_WAIT:-180}s"
echo "E2E lock acquired: $LOCK (${#FILES[@]} flow(s))"

mkdir -p "$OUT"
RC=0
for f in "${FILES[@]}"; do
  # E2E_NO_CLEAR=1: keep a cart seeded by a previous run (cart/run-oos-line.sh
  # phase 2). Never set it for a directory/tag sweep — isolation is the default.
  [ -n "${E2E_NO_CLEAR:-}" ] || node scripts/e2e-fixtures.mjs clear-cart || fail "fixtures clear-cart ($f)"
  name="$(basename "$f" .yaml)"
  set +e
  maestro test "${MAESTRO_DEVICE[@]}" --format JUNIT --output "$OUT/junit-$name.xml" \
    --test-output-dir "$OUT/debug" "$f" 2>&1 | tee -a "$OUT/console.log"
  frc="${PIPESTATUS[0]}"
  set -e
  [ "$frc" -gt "$RC" ] && RC="$frc"
done

echo "E2E done rc=$RC artifacts=$OUT"
exit "$RC"
