#!/usr/bin/env bash
# Buy Again leg — opens city hours first (store 07:00–23:30; checkout is
# blocked overnight), then places a real COD order. Mirrors payment/run-all.sh.
# Exit: 0 = flow passed, 1 = flow failed, 2 = fixture failure.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

ADMIN='99999999-9999-4999-8999-999999999999'
BASE="${E2E_API_BASE:-http://localhost:3000}"
token() {
  curl -sf -X POST "$BASE/auth/dev-login" -H 'content-type: application/json' \
    -d "{\"userId\":\"$ADMIN\"}" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).token))'
}
patch_hours() {
  curl -sf -X PATCH "$BASE/config/cities/gurgaon" \
    -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
    -d "{\"openLocal\":\"$1\",\"closeLocal\":\"$2\"}" >/dev/null
}
TOKEN="$(token)" || { echo "hours fixture: admin login failed" >&2; exit 2; }
RESTORE=0
restore() { [ "$RESTORE" = 1 ] && patch_hours 07:00 23:30 || true; }
trap restore EXIT
patch_hours 00:00 23:59 || { echo "hours fixture: PATCH gurgaon failed" >&2; exit 2; }
RESTORE=1

exec "$ROOT/scripts/e2e-buyer.sh" "$HERE/buy-again.yaml"
