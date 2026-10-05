#!/usr/bin/env bash
# Grocery suite — the ONLY way to run every grocery flow back-to-back.
#
#   apps/buyer-mobile/.maestro/grocery/run-all.sh
#
# Bare legs share one runner lock (cart reset between files). Stock/duplicate
# legs stay in their wrappers (API fixtures + post-check).
#
# Exit: 0 = all legs passed, 1 = a leg failed, 2 = fixture/environment failure.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

RC=0
step() {
  echo ""
  echo "=== grocery: $* ==="
  "$@" || { rc=$?; [ "$rc" -gt "$RC" ] && RC=$rc; }
}

step "$ROOT/scripts/e2e-buyer.sh" \
  "$HERE/journey.yaml" \
  "$HERE/quantity.yaml" \
  "$HERE/persistence.yaml" \
  "$HERE/multi-product.yaml" \
  "$HERE/pdp-detail.yaml"
step "$HERE/run-duplicate-add.sh"
step "$HERE/run-stock-out.sh"
step "$HERE/run-stock-cap.sh"
step "$HERE/run-stock-change.sh"
step "$HERE/run-visual.sh"
step "$HERE/run-buy-again.sh"
# location leg LAST: it leaves the device on serviceable Gurgaon coords
# (equivalent-healthy), so nothing after it may assume serviceable === null.
step "$HERE/run-location-change.sh"

echo ""
echo "=== grocery suite done rc=$RC ==="
exit "$RC"
