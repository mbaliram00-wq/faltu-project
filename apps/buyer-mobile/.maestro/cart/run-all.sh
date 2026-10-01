#!/usr/bin/env bash
# Cart/checkout suite. Runner resets cart BETWEEN files (one lock).
#
#   apps/buyer-mobile/.maestro/cart/run-all.sh
#
# checkout-no-address.yaml lives in run-no-address.sh (pin-clear fixture).
# Exit: 0 = all passed, 1 = a leg failed, 2 = environment.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

"$ROOT/scripts/e2e-buyer.sh" \
  "$HERE/empty.yaml" \
  "$HERE/journey.yaml" \
  "$HERE/quantity.yaml" \
  "$HERE/persistence.yaml" \
  "$HERE/checkout.yaml" \
  "$HERE/back.yaml" \
  "$HERE/add-to-cart.yaml" \
  "$HERE/back-stack.yaml" \
  "$HERE/bill-details.yaml" \
  "$HERE/checkout-nav.yaml"
