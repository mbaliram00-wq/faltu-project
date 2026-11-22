#!/usr/bin/env bash
# Location-permission-denied flow is isolated because it mutates emulator permission state.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec "$ROOT/scripts/e2e-buyer.sh" "$HERE/gps-permission-denied.yaml"
