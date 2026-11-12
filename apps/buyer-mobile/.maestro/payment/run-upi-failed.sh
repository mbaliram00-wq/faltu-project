#!/usr/bin/env bash
# UPI failure scenario: checkout PREPAID → payment PENDING → payment.failed
# webhook → order CANCELLED + stock released; UI shows the cancelled order.
# API-state manipulation lives here (bash), never inside the device flow.
# Exit: flow codes (0 pass / 1 fail), 2 = fixture/environment failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
BASE="${API_URL:-${E2E_API_BASE:-http://localhost:3000}}"
export API_URL="$BASE"
BUYER="${E2E_BUYER_ID:-${EXPO_PUBLIC_E2E_BUYER_ID:-11111111-1111-4111-8111-111111111111}}"
STORE='22222222-2222-4222-8222-222222222222'
BUTTER='33333333-3333-4333-8333-333333333333'
SECRET="${PAYMENT_WEBHOOK_SECRET:-dev-webhook-secret-change-me}"

fail() { echo "upi-failed fixture: $*" >&2; exit 2; }

node "$ROOT/scripts/local-test-target-guard.mjs" "$BASE" E2E_API_BASE || fail "unsafe E2E API target"

token() {
  curl -sf -X POST "$BASE/auth/dev-login" -H 'content-type: application/json' \
    -d "{\"userId\":\"$BUYER\"}" \
    | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).token))'
}
jfield() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j['$1'])})"; }

TOKEN="$(token)" || fail "dev-login failed"

curl -sf -X DELETE "$BASE/cart" -H "Authorization: Bearer $TOKEN" >/dev/null || fail "clear cart failed"

# Baseline BEFORE add: cart-add places a SOFT hold (AVAILABLE -1, SOFT +1),
# so a post-add read would be off by 1 vs. the post-cancel state.
INV_BEFORE="$(curl -sf "$BASE/inventory/$STORE/$BUTTER" -H "Authorization: Bearer $TOKEN" | jfield available)" || fail "inventory read failed"

curl -sf -X POST "$BASE/cart/items" -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d "{\"storeId\":\"$STORE\",\"productId\":\"$BUTTER\",\"quantity\":1}" >/dev/null || fail "add item failed"

# Every checkout attempt obtains a fresh buyer/cart/options-bound quote.
# The per-buyer checkout idempotency guard may reject a competing flow.
ORDER=''
for attempt in 1 2 3 4 5; do
  QUOTE_ID="$(curl -sf -X POST "$BASE/cart/quote" -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
    -d '{"citySlug":"gurgaon","paymentMethod":"PREPAID"}' | jfield quoteId)" || QUOTE_ID=''
  if [ -n "$QUOTE_ID" ]; then
    if ORDER="$(curl -sf -X POST "$BASE/cart/checkout" -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
      -d "{\\"citySlug\\":\\"gurgaon\\",\\"paymentMethod\\":\\"PREPAID\\",\\"quoteId\\":\\"$QUOTE_ID\\"}" \
      | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).order.id))')" && [ -n "$ORDER" ] && [ "$ORDER" != "undefined" ]; then
      break
    fi
  fi
  [ "$attempt" = 5 ] && fail "quoted checkout failed after retries"
  sleep 10
done

PAYMENT="$(curl -sf -X POST "$BASE/payments/checkout" -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d "{\"orderId\":\"$ORDER\",\"idempotencyKey\":\"upifail-$ORDER\"}" | jfield id)" || fail "payment checkout failed"
[ -n "$PAYMENT" ] || fail "payment checkout returned no id"

curl -sf -X POST "$BASE/payments/webhook" -H "x-webhook-secret: $SECRET" -H 'content-type: application/json' \
  -d "{\"paymentId\":\"$PAYMENT\",\"gatewayTxId\":\"mock_tx_$ORDER\",\"event\":\"payment.failed\"}" \
  | jfield status | grep -qx FAILED || fail "payment not FAILED after webhook"

STATUS="$(curl -sf "$BASE/orders/$ORDER" -H "Authorization: Bearer $TOKEN" | jfield status)" || fail "order read failed"
[ "$STATUS" = "CANCELLED" ] || fail "order status $STATUS != CANCELLED"

INV_AFTER="$(curl -sf "$BASE/inventory/$STORE/$BUTTER" -H "Authorization: Bearer $TOKEN" | jfield available)" || fail "inventory re-read failed"
[ "$INV_AFTER" = "$INV_BEFORE" ] || fail "stock not released: $INV_BEFORE -> $INV_AFTER"

echo "order $ORDER cancelled, stock $INV_BEFORE -> $INV_AFTER"

"$ROOT/scripts/e2e-buyer.sh" "$HERE/upi-failed.yaml"
