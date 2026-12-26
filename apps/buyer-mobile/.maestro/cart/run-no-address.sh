#!/usr/bin/env bash
# No-address scenario wrapper: drop the seed buyer's delivery pins → run
# checkout-no-address.yaml → restore the pins. API-state manipulation lives
# here (bash/node), never inside the device flow.
# Exit: flow's code (0 pass / 1 fail), 2 = fixture/environment failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

# Hold the shared runner lock across pin/cart setup, the Maestro flow and the
# restore so these shared-buyer mutations never overlap another flow. Redirect
# the runner's own flock while we hold it to avoid self-deadlock.
exec 7>/tmp/faltu-e2e.lock
flock -x 7
export E2E_LOCK=/tmp/faltu-e2e-no-address.lock

SNAP="$(node "$HERE/pins.mjs" snapshot)" || exit 2

RESTORE=0
restore() {
  [ "$RESTORE" = 1 ] || return 0
  node "$HERE/pins.mjs" restore "$SNAP" || echo "pin restore FAILED — seed buyer has no saved addresses" >&2
}
trap restore EXIT

node "$HERE/pins.mjs" clear || exit 2
RESTORE=1
node "$HERE/pins.mjs" seed-cart || exit 2

E2E_NO_CLEAR=1 "$ROOT/scripts/e2e-buyer.sh" "$HERE/checkout-no-address.yaml"
