#!/usr/bin/env bash
# Visual regression captures for the cart (§51/§41-42):
#   1) large system font (font_scale 1.3)
#   2) compact window 960x1706 (320dp @ density 480)
#   3) large window 1236x2751 (412dp @ density 480)
#   4) dark mode (flow itself restores light)
# Baseline 1080x1920 (360dp) comes from every normal cart flow screenshot.
# Exits at the first failure; traps restore font + size either way.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
BASELINE_SIZE=1080x1920

cleanup() {
  adb shell settings put system font_scale 1.0 >/dev/null 2>&1 || true
  adb shell wm size "$BASELINE_SIZE" >/dev/null 2>&1 || true
}
trap cleanup EXIT

run() { "$ROOT/scripts/e2e-buyer.sh" "$HERE/$1"; }

# --- 1) large font -----------------------------------------------------------
echo "visual: font_scale 1.3"
adb shell settings put system font_scale 1.3
adb shell am force-stop app.faltu.buyer
run visual-filled.yaml
adb shell settings put system font_scale 1.0

# --- 2+3) window sizes -------------------------------------------------------
for size in 960x1706 1236x2751; do
  echo "visual: wm size $size"
  adb shell wm size "$size"
  adb shell am force-stop app.faltu.buyer
  run visual-filled.yaml
  adb shell wm size "$BASELINE_SIZE"
done

# --- 4) dark mode ------------------------------------------------------------
echo "visual: dark mode"
run visual-dark.yaml

echo "visual captures done"
