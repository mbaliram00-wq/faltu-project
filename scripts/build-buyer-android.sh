#!/usr/bin/env bash
# build-buyer-android.sh — build + install the buyer-mobile debug APK.
#
#   scripts/build-buyer-android.sh          # prebuild → gradle → adb install
#   SKIP_PREBUILD=1 scripts/build-buyer-android.sh   # reuse existing android/ gen
#   FORCE_BUILD=1  …                        # skip the RAM gate (manual override)
#
# Memory precondition: gradle cold builds peak ~3G; on the 8G host the emulator
# must not be booting concurrently (boot peak also ~3G → OOM). Refuses when
# available RAM+swap < 4G.
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$PWD/apps/buyer-mobile"

fail() { echo "build-buyer-android FAIL: $*" >&2; exit 2; }

# --- memory gate (host OOM killer took qemu once; don't repeat) -------------
# FORCE_BUILD=1 skips the check (you know your host better than the gate).
if [[ "${FORCE_BUILD:-0}" != "1" ]]; then
  avail_kb=$(awk '/MemAvailable/{print $2}' /proc/meminfo)
  swap_free_kb=$(awk '/SwapFree/{print $2}' /proc/meminfo)
  if (( avail_kb + swap_free_kb < 4 * 1024 * 1024 )); then
    fail "only $(((avail_kb + swap_free_kb) / 1024))M RAM+swap free — need ≥4G (kill gradle/kotlin daemons or stop emulator first; FORCE_BUILD=1 to override)"
  fi
fi

# --- 1. native project ------------------------------------------------------
if [[ "${SKIP_PREBUILD:-0}" != "1" ]]; then
  (cd "$APP_DIR" && npx expo prebuild --platform android --no-install)
fi
[[ -d "$APP_DIR/android" ]] || fail "android/ missing after prebuild"

# --- 2. gradle assembleDebug ------------------------------------------------
(cd "$APP_DIR/android" && ./gradlew -q assembleDebug) || fail "gradle assembleDebug (see output above)"

APK="$APP_DIR/android/app/build/outputs/apk/debug/app-debug.apk"
[[ -f "$APK" ]] || fail "APK not produced at $APK"
ls -lh "$APK"

# --- 3. install (device optional) -------------------------------------------
if adb devices 2>/dev/null | grep -qw device; then
  adb install -r "$APK"
  echo "build-buyer-android OK: installed $APK"
else
  echo "build-buyer-android OK: $APK built (no device connected — install later)"
fi
