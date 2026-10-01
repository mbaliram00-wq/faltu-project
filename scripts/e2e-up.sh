#!/usr/bin/env bash
# e2e-up.sh — bring up the full E2E environment (idempotent).
#
#   scripts/e2e-up.sh          # docker + emulator + metro + adb wiring
#
# Brings up: postgres, redis-state, monolith (:3000), ws-gateway,
# Android emulator (AVD `faltu`), Metro (:8081), adb reverses, screen wake,
# stylus handwriting off. Safe to re-run after a host reboot or env death.
#
# Exit: 0 = ready (backend + metro + device healthy), 2 = something failed.
set -uo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

fail() { echo "e2e-up FAIL: $*" >&2; exit 2; }

# 1. Docker backend
docker info >/dev/null 2>&1 || fail "docker daemon not running"
docker compose up -d postgres redis-state monolith ws-gateway || fail "compose up"

# 2. Emulator (only if none booted)
if ! adb devices 2>/dev/null | grep -qw device; then
  setsid nohup emulator -avd faltu -netdelay none -netspeed full -no-snapshot-save \
    >/tmp/opencode/emu.log 2>&1 </dev/null &
fi

# 3. Metro (only if :8081 not answering)
if ! curl -sf http://localhost:8081/status >/dev/null; then
  setsid nohup bash -c "cd '$PWD/apps/buyer-mobile' && npx expo start --port 8081" \
    >/tmp/opencode/metro.log 2>&1 </dev/null &
fi

# 4. Wait for device / backend / metro
for i in $(seq 1 50); do adb devices 2>/dev/null | grep -qw device && break; sleep 2; done
adb devices 2>/dev/null | grep -qw device || fail "no booted Android device (see /tmp/opencode/emu.log)"
for i in $(seq 1 40); do curl -sf http://localhost:3000/health >/dev/null && break; sleep 2; done
curl -sf http://localhost:3000/health >/dev/null || fail "backend :3000 not healthy"
for i in $(seq 1 40); do curl -sf http://localhost:8081/status >/dev/null && break; sleep 2; done
curl -sf http://localhost:8081/status >/dev/null || fail "metro :8081 not answering (see /tmp/opencode/metro.log)"

# 5. Device wiring
adb reverse tcp:3000 tcp:3000 >/dev/null || fail "adb reverse 3000"
adb reverse tcp:8081 tcp:8081 >/dev/null || fail "adb reverse 8081"
adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
adb shell settings put secure stylus_handwriting_enabled 0 2>/dev/null || true

echo "e2e-up READY (backend=3000 metro=8081 device=$(adb devices | awk 'NR==2{print $1}'))"
