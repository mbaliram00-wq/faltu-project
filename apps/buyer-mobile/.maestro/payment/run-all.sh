#!/usr/bin/env bash
# Payment suite. COD needs the hours wrapper (store closed overnight).
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

# Open city hours once for both place-order flows (store 07:00–23:30 IST).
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

RC=0
step() {
  echo ""
  echo "=== payment: $* ==="
  "$@" || { rc=$?; [ "$rc" -gt "$RC" ] && RC=$rc; }
}

# Orders created during THIS suite window (createdAt desc, limit 200 — the
# since filter keeps historical runs from masking a delta).
SINCE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# Wrapper assertion: flow placed exactly one order.
check_count() {
  local before after
  before="$(node "$ROOT/scripts/e2e-fixtures.mjs" orders-count "$SINCE")" || return 2
  step "$ROOT/scripts/e2e-buyer.sh" "$1"
  after="$(node "$ROOT/scripts/e2e-fixtures.mjs" orders-count "$SINCE")" || return 2
  echo "orders-count since $SINCE: $before -> $after"
  [ "$((after - before))" -eq 1 ] || { echo "expected exactly +1 order" >&2; return 1; }
}

# Wrapper assertion: newest order status after the flow (backend truth).
check_status() {
  local st
  step "$ROOT/scripts/e2e-buyer.sh" "$1"
  st="$(node "$ROOT/scripts/e2e-fixtures.mjs" newest-status)" || return 2
  echo "newest-status: $st"
  [ "$st" = "$2" ] || { echo "expected newest status $2" >&2; return 1; }
}

step "$ROOT/scripts/e2e-buyer.sh" "$HERE/cod.yaml"
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/orders.yaml"
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/coupon.yaml"
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/coupon-invalid.yaml"
# UPI/Card are disabled on mobile; verify the disabled UI, not fake PSP success.
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/upi.yaml"
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/track.yaml"
step check_status "$HERE/cancel.yaml" CANCELLED
step "$ROOT/scripts/e2e-buyer.sh" "$HERE/restart.yaml"
step check_count "$HERE/duplicate.yaml"
# Historical mock-UPI failure journey is excluded: new prepaid checkouts
# are refused unless the isolated YouPI sandbox is enabled (web only).
# Do not reintroduce a mock-confirm path to make this test pass.

echo ""
echo "=== payment suite done rc=$RC ==="
exit "$RC"
