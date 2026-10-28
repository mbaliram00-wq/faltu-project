#!/usr/bin/env bash
# Partner mobile E2E runner (Maestro, one emulator).
#
#   apps/dark-store-mobile/.maestro/run.sh            # all flows
#   FLOWS="smoke scan" apps/dark-store-mobile/.maestro/run.sh
#
# Needs: booted emulator (adb reverse 8081/3000), partner Metro on :8081,
# docker monolith on :3000. Same stack scripts/e2e-up.sh keeps alive — but
# keep-stack pins buyer Metro to :8081; run this with buyer Metro stopped
# (partner Metro owns the port during partner runs).
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

DIR=apps/dark-store-mobile/.maestro
LOG_DIR="${FALTU_E2E_LOG_DIR:-$HOME/.cache/faltu-e2e}"
mkdir -p "$LOG_DIR"

# Docker monolith uses its own JWT secret (compose env), not .env default.
OTP_HMAC_SECRET='development-docker-secret-at-least-32-chars!!'
export OTP_HMAC_SECRET
TOKEN=$(node scripts/mint-token.mjs partner | tail -1)

# Seeded barcode (packages/db/prisma/seed.ts — Amul Butter 100g).
BARCODE=8901030500015
COUNT_QTY=7

# Fresh 1-line PICKING order for the picklist stepper (id changes per run).
ORDER_ID=$(docker exec faltu-project-postgres-1 psql -U faltu -d faltudb -tA -c \
  "SELECT o.id FROM \"Order\" o WHERE o.\"storeId\"='22222222-2222-4222-8222-222222222222' AND o.status='PICKING' ORDER BY o.\"createdAt\" LIMIT 1")
if [ -z "$ORDER_ID" ]; then
  echo "no PICKING order — run scripts/demo-e2e.sh or reseed first" >&2
  exit 2
fi
ORDER_SHORT_ID="${ORDER_ID:0:8}"

# One SKU with 0 available exercises the Out-of-stock home card + inventory filter.
docker exec faltu-project-postgres-1 psql -U faltu -d faltudb -tA -c \
  "UPDATE \"StockSlot\" SET quantity=0 WHERE status='AVAILABLE' AND \"storeId\"='22222222-2222-4222-8222-222222222222' AND (SELECT count(*) FROM \"StockSlot\" t2 WHERE t2.\"storeId\"='22222222-2222-4222-8222-222222222222' AND t2.status='AVAILABLE' AND t2.quantity=0) = 0 AND \"productId\" <> '33333333-3333-4333-8333-333333333333' AND id=(SELECT id FROM \"StockSlot\" WHERE \"storeId\"='22222222-2222-4222-8222-222222222222' AND status='AVAILABLE' AND quantity > 0 AND \"productId\" <> '33333333-3333-4333-8333-333333333333' ORDER BY id LIMIT 1)" >/dev/null

curl -sf http://localhost:3000/healthz >/dev/null || { echo "backend :3000 down" >&2; exit 2; }
curl -sf http://localhost:8081/status >/dev/null || { echo "Metro :8081 down (partner Metro, not buyer)" >&2; exit 2; }
adb devices | awk '$2=="device"{found=1} END{exit !found}' || { echo "no adb device" >&2; exit 2; }

FLOW_NAMES=${FLOWS:-"smoke scan count intake picklist switch nav"}
FILES=""
for f in $FLOW_NAMES; do FILES="$FILES $DIR/$f.yaml"; done

# Pin one device — bare maestro picks arbitrarily with 2+ attached.
# E2E_DEVICE overrides. Else first non-emulator (USB phone), else emulator.
DEVICE=${E2E_DEVICE:-$(adb devices | awk '$2=="device" && $1 !~ /^emulator/{print $1; exit}')}
DEVICE=${DEVICE:-$(adb devices | awk '$2=="device" && $1 ~ /^emulator/{print $1; exit}')}
[ -n "$DEVICE" ] || { echo "no device attached" >&2; exit 2; }

echo "running:$FILES (device $DEVICE)"
# shellcheck disable=SC2086
maestro test $FILES \
  --device "$DEVICE" \
  -e TOKEN="$TOKEN" \
  -e BARCODE="$BARCODE" \
  -e COUNT_QTY="$COUNT_QTY" \
  -e ORDER_SHORT_ID="$ORDER_SHORT_ID" \
  -e ORDER_FULL_ID="$ORDER_ID" \
  2>&1 | tee "$LOG_DIR/partner-e2e.log"

echo "partner e2e OK"
