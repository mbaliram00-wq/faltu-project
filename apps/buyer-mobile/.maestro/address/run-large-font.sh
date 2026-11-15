#!/usr/bin/env bash
# Address/checkout text scaling visual validation.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../../.." && pwd)"
cleanup() { adb shell settings put system font_scale 1.0 >/dev/null 2>&1 || true; }
trap cleanup EXIT
adb shell settings put system font_scale 1.8
adb shell am force-stop app.faltu.buyer
"$ROOT/scripts/e2e-buyer.sh" "$HERE/large-font.yaml"
