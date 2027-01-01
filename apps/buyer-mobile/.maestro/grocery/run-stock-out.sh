#!/usr/bin/env bash
# Stock-out scenario wrapper: shrink butter to 0 → run stock-out.yaml → restore.
# API-state manipulation lives here (bash), never inside the device flow.
# Exit: flow's code (0 pass / 1 fail), 2 = fixture/environment failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
BUTTER='33333333-3333-4333-8333-333333333333'
TARGET=0

# Keep the runner's shared lock through setup and restoration. The inner
# runner needs its own lock to avoid waiting on this wrapper.
LOCK="${E2E_LOCK:-/tmp/faltu-e2e.lock}"
exec 7>"$LOCK"
flock -w "${E2E_LOCK_WAIT:-180}" 7 || { echo "stock fixture: runner lock unavailable" >&2; exit 2; }

# Release the previous cart's holds before measuring stock. Otherwise the
# runner's normal cart reset can put a pack back on the shelf after reserve.
export API_URL="${API_URL:-${E2E_API_BASE:-http://localhost:3000}}"
node "$ROOT/scripts/local-test-target-guard.mjs" "$API_URL" API_URL || exit 2
node "$ROOT/scripts/e2e-fixtures.mjs" clear-cart >/dev/null || exit 2

json_field() {
  node -e '
    const [field, productId, target] = process.argv.slice(1);
    const result = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const qty = result[field];
    if (result.productId !== productId || !Number.isSafeInteger(qty) || qty < 0 ||
        (field === "reserved" && (result.ok !== true || result.target !== Number(target) ||
          result.before !== qty + result.target))) {
      console.error("stock fixture: unconfirmed " + field + " quantity");
      process.exit(2);
    }
    console.log(qty);
  ' "$1" "$BUTTER" "$TARGET"
}
available() { node "$HERE/stock.mjs" capture "$BUTTER" | json_field available; }

restore() {
  if [ "$RESERVED" -gt 0 ] && ! node "$HERE/stock.mjs" undo "$BUTTER" "$RESERVED"; then
    echo "stock restore FAILED: could not release $RESERVED units" >&2
    exit 2
  fi
  if [ "$(available)" != "$BEFORE" ]; then
    echo "stock restore FAILED: expected $BEFORE available" >&2
    exit 2
  fi
}
BEFORE="$(available)" || exit 2
RESERVED="$(node "$HERE/stock.mjs" set "$BUTTER" "$TARGET" | json_field reserved)" || exit 2
trap restore EXIT

if [ "$(available)" != "$TARGET" ]; then
  echo "stock fixture: expected $TARGET available" >&2
  exit 2
fi

E2E_LOCK="$LOCK.stock-out" "$ROOT/scripts/e2e-buyer.sh" "$HERE/stock-out.yaml"
