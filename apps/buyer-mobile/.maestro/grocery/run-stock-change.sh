#!/usr/bin/env bash
# Stock-change scenario: baseline UI (stock 42 → "In stock") → shrink butter
# to 2 → rerun → UI must show "Only 2 left" + cap at 2. API-state manipulation
# lives here (bash), never inside the device flow.
# Exit: flow's code (0 pass / 1 fail), 2 = fixture/environment failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
BUTTER='33333333-3333-4333-8333-333333333333'
TARGET=2

json_field() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j['$1'])})"; }

BEFORE="$(node "$HERE/stock.mjs" capture "$BUTTER" | json_field available)" || exit 2
if [ "$BEFORE" -le 3 ]; then
  echo "stock fixture: available $BEFORE ≤ 3 — baseline needs > 3 (fix seed/stock first)" >&2
  exit 2
fi
RESERVED=$((BEFORE - TARGET))

RESTORE=0
restore() {
  [ "$RESTORE" = 1 ] || return 0
  node "$HERE/stock.mjs" undo "$BUTTER" "$RESERVED" || echo "stock restore FAILED (available is short by $RESERVED)" >&2
}
trap restore EXIT

# 1) baseline: UI agrees the product is in stock while the server says > 3
"$ROOT/scripts/e2e-buyer.sh" "$HERE/stock-change-before.yaml"

# 2) mutate server stock, then the UI must follow after a fresh load
node "$HERE/stock.mjs" set "$BUTTER" "$TARGET" >/dev/null || exit 2
RESTORE=1
"$ROOT/scripts/e2e-buyer.sh" "$HERE/stock-change-after.yaml"
