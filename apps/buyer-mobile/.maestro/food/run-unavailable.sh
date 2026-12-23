#!/usr/bin/env bash
# Shrink Cheese Burger stock to 0 → run unavailable.yaml → restore.
# API-state lives here, never inside the device flow.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
ITEM='61000000-0000-4000-8000-000000000141'
TARGET=0

json_field() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j['$1'])})"; }

# A cart left over from a previous leg would make unavailable.yaml's cart
# assertion ambiguous — reset it before capturing the stock baseline.
node "$ROOT/scripts/e2e-fixtures.mjs" clear-cart

BEFORE="$(node "$HERE/stock.mjs" capture "$ITEM" | json_field available)" || exit 2
RESERVED=$((BEFORE - TARGET))
if [ "$RESERVED" -lt 0 ]; then
  echo "stock fixture: available $BEFORE < target $TARGET — refusing to invent stock" >&2
  exit 2
fi

RESTORE=0
restore() {
  [ "$RESTORE" = 1 ] || return 0
  node "$HERE/stock.mjs" undo "$ITEM" "$RESERVED" || echo "stock restore FAILED (available is short by $RESERVED)" >&2
}
trap restore EXIT

if [ "$RESERVED" -gt 0 ]; then
  node "$HERE/stock.mjs" set "$ITEM" "$TARGET" >/dev/null || exit 2
  RESTORE=1
fi

"$ROOT/scripts/e2e-buyer.sh" "$HERE/unavailable.yaml"
