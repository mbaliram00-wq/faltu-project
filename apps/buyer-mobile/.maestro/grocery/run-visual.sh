#!/usr/bin/env bash
# Grocery visual capture: large font (1.3) + dark mode in one leg.
# Exits at the first failure; traps restore font + night mode either way.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
SERIAL="${E2E_DEVICE:-$(adb devices | awk '/^emulator-/{print $1; exit}')}"
[ -n "$SERIAL" ] || { echo "no emulator for visual leg" >&2; exit 2; }

cleanup() {
  adb -s "$SERIAL" shell settings put system font_scale 1.0 >/dev/null 2>&1 || true
  adb -s "$SERIAL" shell cmd uimode night no >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "visual: font_scale 1.3 + night yes"
adb -s "$SERIAL" shell settings put system font_scale 1.3
adb -s "$SERIAL" shell cmd uimode night yes
adb -s "$SERIAL" shell am force-stop app.faltu.buyer

RC=0
"$ROOT/scripts/e2e-buyer.sh" "$HERE/visual-large.yaml" || RC=$?
exit "$RC"
