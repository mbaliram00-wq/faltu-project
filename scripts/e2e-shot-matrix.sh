#!/usr/bin/env bash
# §56 Device Test Matrix — 4 viewport widths × 3 captures = 12 screenshots.
#
#   scripts/e2e-shot-matrix.sh
#
# Widths are DP (320/360/390/430, per §56); the emulator runs a density
# override of 420dpi, so px = dp × 2.625. The display size is restored on exit.
# Output: e2e-artifacts/shots-matrix-<stamp>/<hero|popular|food>-<dp>dp.png
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

command -v adb >/dev/null || { echo "no adb" >&2; exit 2; }
command -v maestro >/dev/null || { echo "no maestro" >&2; exit 2; }

DENSITY_DP="${SHOT_DENSITY:-420}"
SCALE=$(awk "BEGIN{print $DENSITY_DP/160}")
# px = dp × scale, rounded to whole pixels
px() { awk "BEGIN{printf \"%d\", $1*$SCALE}"; }

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="$ROOT/e2e-artifacts/shots-matrix-$STAMP"
FLOW="$ROOT/apps/buyer-mobile/.maestro/home/home-shot.yaml"
# SHOT_WIDTHS lets a single failed width be retried without re-shooting all four.
WIDTHS=(${SHOT_WIDTHS:-320 360 390 430})

ORIG_SIZE="$(adb shell wm size | awk '/Override/{print $3}')"
ORIG_SIZE="${ORIG_SIZE:-$(adb shell wm size | awk '/Physical/{print $3}')}"
ORIG_SIZE="${ORIG_SIZE//$'\r'/}"
restore() {
  if [ -n "${ORIG_SIZE:-}" ]; then adb shell wm size "$ORIG_SIZE" >/dev/null; fi
}
trap restore EXIT

mkdir -p "$OUT"
rc=0
for dp in "${WIDTHS[@]}"; do
  w="$(px "$dp")"
  h="$(echo "$ORIG_SIZE" | cut -dx -f2)"
  echo "=== ${dp}dp → ${w}x${h} ==="
  adb shell wm size "${w}x${h}" >/dev/null
  if ! "$ROOT/scripts/e2e-buyer.sh" "$FLOW"; then rc=1; fi
  run="$(ls -1dt "$ROOT"/e2e-artifacts/2*/ | head -1)"
  n=0
  for s in home-hero home-popular home-food; do
    src="$(find "$run" -name "${s}.png" -print -quit 2>/dev/null || true)"
    if [ -n "$src" ]; then cp "$src" "$OUT/${s}-${dp}dp.png"; n=$((n+1)); fi
  done
  echo "captured $n/3 at ${dp}dp"
done

want=$((${#WIDTHS[@]} * 3))
count="$(find "$OUT" -name '*.png' | wc -l)"
echo "§56 matrix: $count/$want shots in $OUT"
[ "$count" -eq "$want" ] || rc=1
exit "$rc"
