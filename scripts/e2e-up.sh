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

# Log dir must exist on any host/CI — never an agent-only temp path.
LOG_DIR="${E2E_LOG_DIR:-${TMPDIR:-/tmp}}"
mkdir -p "$LOG_DIR" || fail "cannot create log dir $LOG_DIR"

# 1. Docker backend
docker info >/dev/null 2>&1 || fail "docker daemon not running"
docker compose up -d postgres redis-state monolith ws-gateway || fail "compose up"

# 2. Emulator (only if none booted)
if ! adb devices 2>/dev/null | grep -qw device; then
  setsid nohup emulator -avd faltu -memory 1536 -netdelay none -netspeed full -no-snapshot-save \
    >"$LOG_DIR/emu.log" 2>&1 </dev/null &
fi

# 3. Metro (only if :8081 not answering)
if ! curl -sf http://localhost:8081/status >/dev/null; then
  setsid nohup bash -c "cd '$PWD/apps/buyer-mobile' && npx expo start --port 8081" \
    >"$LOG_DIR/metro.log" 2>&1 </dev/null &
fi

# 4. Wait for device / backend / metro
for i in $(seq 1 50); do adb devices 2>/dev/null | grep -qw device && break; sleep 2; done
adb devices 2>/dev/null | grep -qw device || fail "no booted Android device (see $LOG_DIR/emu.log)"
for i in $(seq 1 40); do curl -sf http://localhost:3000/health >/dev/null && break; sleep 2; done
curl -sf http://localhost:3000/health >/dev/null || fail "backend :3000 not healthy"
for i in $(seq 1 40); do curl -sf http://localhost:8081/status >/dev/null && break; sleep 2; done
curl -sf http://localhost:8081/status >/dev/null || fail "metro :8081 not answering (see $LOG_DIR/metro.log)"

# 5. Device wiring
adb reverse tcp:3000 tcp:3000 >/dev/null || fail "adb reverse 3000"
adb reverse tcp:8081 tcp:8081 >/dev/null || fail "adb reverse 8081"
adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
adb shell settings put secure stylus_handwriting_enabled 0 2>/dev/null || true

# 6. Watchdog — restores emulator/metro/backend if OOM kills them mid-run.
# systemd user unit first (survives shell exit + Restart=always), setsid fallback.
if ! pgrep -f '[k]eep-stack\.sh' >/dev/null 2>&1; then
  systemctl --user start faltu-keep-stack 2>/dev/null \
    || systemd-run --user --no-block --unit=faltu-keep-stack \
         --property=Restart=always --property=RestartSec=10 \
         --setenv=PATH="$PATH" --setenv=HOME="$HOME" --setenv=E2E_LOG_DIR="$LOG_DIR" \
         /bin/bash "$PWD/scripts/keep-stack.sh" 2>/dev/null \
    || setsid nohup bash scripts/keep-stack.sh >"$LOG_DIR/keep-stack.log" 2>&1 </dev/null &
fi

echo "e2e-up READY (backend=3000 metro=8081 device=$(adb devices | awk 'NR==2{print $1}'))"
