#!/usr/bin/env bash
# keep-stack.sh — background watchdog for the local E2E stack.
#
# This 6.9GB dev box kernel-OOM-kills qemu/opencode under agent load
# (lessons-ledger 2026-09-30). Every 20s: emulator, adb reverses, Metro,
# docker backend get restored if dead. Runs as user unit faltu-keep-stack
# (Restart=always); e2e-up.sh starts it. Backs off when things flap so a
# hopeless crash-loop can't burn a core.
set -uo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" || exit 1
LOG_DIR="${FALTU_E2E_LOG_DIR:-$HOME/.cache/faltu-e2e}"
mkdir -p "$LOG_DIR"

log() { echo "$(date '+%F %T') $*" >>"$LOG_DIR/keep-stack.log"; }

fails=0
last_emu=""; last_metro=""

while true; do
  # Backoff: 20s normally, up to 80s while the same target keeps flapping.
  sleep $(( 20 + 20 * (fails > 2 ? 3 : fails) ))
  up=0

  # Emulator — gate on qemu only (a physical device on adb must not mask a
  # dead emulator when 2+ devices are attached).
  if pgrep -f 'qemu-system.*avd faltu' >/dev/null 2>&1; then
    up=1   # alive, possibly still booting
  else
    now=$(date +%s)
    # relaunch limiter: ≥60s between boots (cold boot is itself ~1GB)
    if [ $(( now - ${last_emu:-0} )) -ge 60 ]; then
      log "restarting emulator (died)"
      last_emu=$now
      setsid nohup emulator -avd faltu -memory 1536 -netdelay none -netspeed full -no-snapshot-save \
        >"$LOG_DIR/emu.log" 2>&1 </dev/null &
    fi
  fi

  # Reverses + wake — idempotent, every attached device (bare adb fails with
  # 2+ devices, so always pin a serial).
  for serial in $(adb devices 2>/dev/null | awk '/[[:space:]]device$/{print $1}'); do
    [ "$(adb -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] || continue
    adb -s "$serial" reverse tcp:8081 tcp:8081 >/dev/null 2>&1
    adb -s "$serial" reverse tcp:3000 tcp:3000 >/dev/null 2>&1
    adb -s "$serial" shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
  done

  # Metro — guard on the process too (port is down while booting).
  if curl -sf --max-time 5 http://localhost:8081/status >/dev/null 2>&1; then
    up=1
  elif ! pgrep -f 'expo start --port 8081' >/dev/null 2>&1; then
    now=$(date +%s)
    if [ $(( now - ${last_metro:-0} )) -ge 60 ]; then
      log "restarting metro (died)"
      last_metro=$now
      setsid nohup bash -c "cd '$PWD/apps/buyer-mobile' && npx expo start --port 8081" \
        >"$LOG_DIR/metro.log" 2>&1 </dev/null &
    fi
  else
    up=1   # booting
  fi

  # Docker backend — unless an E2E leg owns the outage window.
  # run-error-recovery.sh drops this marker while it deliberately stops
  # monolith; without it the watchdog resurrected the backend mid-leg
  # (seen 2026-10-01: "restarting docker backend" 7s after the stop).
  if [ -e "$LOG_DIR/docker-restore.disabled" ]; then
    :   # deliberate outage — do not resurrect the backend
  elif curl -sf --max-time 5 http://localhost:3000/health >/dev/null 2>&1; then
    up=1
  else
    log "restarting docker backend"
    docker compose up -d postgres redis-state monolith ws-gateway >/dev/null 2>&1 || true
  fi

  if [ "$up" = "1" ]; then fails=0; else fails=$(( fails + 1 )); fi
done
