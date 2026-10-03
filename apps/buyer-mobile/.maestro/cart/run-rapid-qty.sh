#!/usr/bin/env bash
# Rapid-qty scenario: burst-tap the stepper, assert the UI, then assert the
# server landed on the same qty (check-qty.mjs). Exit: 0 pass / 1 fail.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

"$ROOT/scripts/e2e-buyer.sh" "$HERE/rapid-qty.yaml"
node "$HERE/check-qty.mjs" 6
