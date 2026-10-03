#!/usr/bin/env bash
# OOS cart-line scenario: add butter (stock healthy) → drop stock to 0 →
# rerun WITHOUT the runner's cart clear → cart must show the unavailable row,
# block checkout, and recover on Remove. API-state manipulation lives here
# (bash), never inside the device flow.
# Exit: flow codes (0 pass / 1 fail), 2 = fixture/environment failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
BUTTER='33333333-3333-4333-8333-333333333333'
TARGET=0

json_field() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j['$1'])})"; }

BEFORE="$(node "$ROOT/apps/buyer-mobile/.maestro/grocery/stock.mjs" capture "$BUTTER" | json_field available)" || exit 2
RESERVED=$((BEFORE - TARGET))
if [ "$RESERVED" -lt 0 ]; then
  echo "stock fixture: available $BEFORE < target $TARGET — refusing to invent stock" >&2
  exit 2
fi

RESTORE=0
restore() {
  [ "$RESTORE" = 1 ] || return 0
  node "$ROOT/apps/buyer-mobile/.maestro/grocery/stock.mjs" undo "$BUTTER" "$RESERVED" \
    || echo "stock restore FAILED (available is short by $RESERVED)" >&2
}
trap restore EXIT

# 1) seed the cart line while stock is healthy
"$ROOT/scripts/e2e-buyer.sh" "$HERE/oos-line-add.yaml"

# 2) shrink to 0, then reopen the cart — no clear between (E2E_NO_CLEAR)
if [ "$RESERVED" -gt 0 ]; then
  node "$ROOT/apps/buyer-mobile/.maestro/grocery/stock.mjs" set "$BUTTER" "$TARGET" >/dev/null || exit 2
  RESTORE=1
fi

E2E_NO_CLEAR=1 "$ROOT/scripts/e2e-buyer.sh" "$HERE/oos-line.yaml"
