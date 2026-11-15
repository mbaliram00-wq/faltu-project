#!/usr/bin/env bash
# Full buyer E2E regression. One emulator — suites are serial by necessity.
# Orchestrated legs stay in their wrappers (stock, hours, backend-break, pins).
#
#   apps/buyer-mobile/.maestro/run-all.sh
#
# Exit: worst suite rc (0 / 1 / 2).
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"

RC=0
step() {
  echo ""
  echo "=== $* ==="
  "$@" || { rc=$?; [ "$rc" -gt "$RC" ] && RC=$rc; }
}

step "$ROOT/scripts/e2e-buyer.sh" \
  "$HERE/smoke.yaml" \
  "$HERE/dev-data.yaml" \
  "$HERE/cart-visual.yaml"

step "$ROOT/scripts/e2e-buyer.sh" "$HERE/auth"
step "$ROOT/scripts/e2e-buyer.sh" \
  "$HERE/home/home-deeplink.yaml" \
  "$HERE/home/home-nav.yaml" \
  "$HERE/home/home-refresh.yaml" \
  "$HERE/home/home-render.yaml" \
  "$HERE/home/home-switch.yaml" \
  "$HERE/home/cuisine-rail.yaml"
step "$HERE/search/run-all.sh"
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/ui"
step "$HERE/address/run-large-font.sh"
step "$HERE/cart/run-all.sh"
step "$HERE/cart/run-no-address.sh"
step "$HERE/food/run-all.sh"
step "$HERE/grocery/run-all.sh"
step "$HERE/payment/run-all.sh"
step "$HERE/home/run-error-recovery.sh"
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/profile"
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/settings"

echo ""
echo "=== buyer e2e regression done rc=$RC ==="
exit "$RC"
