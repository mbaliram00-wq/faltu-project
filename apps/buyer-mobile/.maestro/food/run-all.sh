#!/usr/bin/env bash
# Food suite. Bare legs share one runner lock (cart reset between files).
# duplicate-add / unavailable keep their stock wrappers.
#
#   apps/buyer-mobile/.maestro/food/run-all.sh
#
# Exit: 0 all passed, 1 a leg failed, 2 fixture/environment.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

RC=0
step() {
  echo ""
  echo "=== food: $* ==="
  "$@" || { rc=$?; [ "$rc" -gt "$RC" ] && RC=$rc; }
}

step "$ROOT/scripts/e2e-buyer.sh" \
  "$HERE/journey.yaml" \
  "$HERE/quantity.yaml" \
  "$HERE/back.yaml"
step "$HERE/run-duplicate-add.sh"
step "$HERE/run-unavailable.sh"

echo ""
echo "=== food suite done rc=$RC ==="
exit "$RC"
