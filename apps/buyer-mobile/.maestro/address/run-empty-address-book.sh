#!/usr/bin/env bash
# Empty-address-book flow requires a unique local test buyer with no pins.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SEED="11111111-1111-4111-8111-111111111111"
BUYER="${E2E_BUYER_ID:-}"
if [ -z "$BUYER" ] || [ "$BUYER" = "$SEED" ]; then
  echo "address empty flow: set E2E_BUYER_ID to the id printed by scripts/e2e-fixtures.mjs fresh-account" >&2
  exit 2
fi
exec "$ROOT/scripts/e2e-buyer.sh" "$HERE/empty-address-book.yaml"
