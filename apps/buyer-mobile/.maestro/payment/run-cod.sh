#!/usr/bin/env bash
# COD place-order: city is closed 23:30–07:00 IST, which blocks Pay. Open
# Gurgaon hours for the flow, restore after. Admin seed: 99999999-… .
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
ADMIN='99999999-9999-4999-8999-999999999999'
BASE="${E2E_API_BASE:-http://localhost:3000}"

token() {
  curl -sf -X POST "$BASE/auth/dev-login" -H 'content-type: application/json' \
    -d "{\"userId\":\"$ADMIN\"}" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).token))'
}

patch_hours() {
  local open="$1" close="$2"
  curl -sf -X PATCH "$BASE/config/cities/gurgaon" \
    -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
    -d "{\"openLocal\":\"$open\",\"closeLocal\":\"$close\"}" >/dev/null
}

TOKEN="$(token)" || { echo "hours fixture: admin login failed" >&2; exit 2; }

RESTORE=0
restore() {
  [ "$RESTORE" = 1 ] || return 0
  patch_hours 07:00 23:30 || echo "hours restore FAILED (gurgaon still 00:00–23:59)" >&2
}
trap restore EXIT

patch_hours 00:00 23:59 || { echo "hours fixture: PATCH gurgaon failed" >&2; exit 2; }
RESTORE=1

"$ROOT/scripts/e2e-buyer.sh" "$HERE/cod.yaml"
