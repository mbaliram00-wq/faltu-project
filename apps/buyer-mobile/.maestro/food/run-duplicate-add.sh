#!/usr/bin/env bash
# UI double-add, then API concurrent POST merge check.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

"$ROOT/scripts/e2e-buyer.sh" "$HERE/duplicate-add.yaml"
node "$HERE/check-cart.mjs"
