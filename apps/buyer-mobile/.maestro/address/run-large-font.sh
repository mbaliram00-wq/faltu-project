#!/usr/bin/env bash
# Address/checkout text scaling visual validation (emulator only).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

SERIAL="${E2E_DEVICE:-$(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" { print $1; exit }')}"
[ -n "$SERIAL" ] || { echo "address visual: boot an Android emulator or set E2E_DEVICE" >&2; exit 2; }
export E2E_DEVICE="$SERIAL"
ADB=(adb -s "$SERIAL")
ORIGINAL_FONT_SCALE="$("${ADB[@]}" shell settings get system font_scale 2>/dev/null | tr -d '\r')"
[ -n "$ORIGINAL_FONT_SCALE" ] || ORIGINAL_FONT_SCALE="1.0"

cleanup() {
  "${ADB[@]}" shell settings put system font_scale "$ORIGINAL_FONT_SCALE" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"${ADB[@]}" shell settings put system font_scale 1.8
"${ADB[@]}" shell am force-stop app.faltu.buyer
"$ROOT/scripts/e2e-buyer.sh" "$HERE/large-font.yaml"
