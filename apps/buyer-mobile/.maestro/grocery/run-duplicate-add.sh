#!/usr/bin/env bash
# Duplicate-add scenario: UI flow double-tap, then API-level concurrent POST
# merge check (check-cart.mjs). Exit: 0 pass / 1 fail, 2 = fixture failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

"$ROOT/scripts/e2e-buyer.sh" "$HERE/duplicate-add.yaml"
node "$HERE/check-cart.mjs"
