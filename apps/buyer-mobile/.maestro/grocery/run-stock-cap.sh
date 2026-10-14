#!/usr/bin/env bash
# Stock-cap scenario wrapper: shrink butter to 1 → run stock-cap.yaml → restore.
# API-state manipulation lives here (bash), never inside the device flow.
# Exit: flow's code (0 pass / 1 fail), 2 = fixture/environment failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
BUTTER='33333333-3333-4333-8333-333333333333'
TARGET=1

json_field() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j['$1'])})"; }

BEFORE="$(node "$HERE/stock.mjs" capture "$BUTTER" | json_field available)" || exit 2
RESERVED=$((BEFORE - TARGET))
if [ "$RESERVED" -lt 0 ]; then
  echo "stock fixture: available $BEFORE < target $TARGET — refusing to invent stock" >&2
  exit 2
fi

RESTORE=0
restore() {
  [ "$RESTORE" = 1 ] || return 0
  node "$HERE/stock.mjs" undo "$BUTTER" "$RESERVED" || echo "stock restore FAILED (available is short by $RESERVED)" >&2
}
trap restore EXIT

if [ "$RESERVED" -gt 0 ]; then
  node "$HERE/stock.mjs" set "$BUTTER" "$TARGET" >/dev/null || exit 2
  RESTORE=1
fi

"$ROOT/scripts/e2e-buyer.sh" "$HERE/stock-cap.yaml"
