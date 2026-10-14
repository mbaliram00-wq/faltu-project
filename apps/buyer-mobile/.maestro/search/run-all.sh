#!/usr/bin/env bash
# Search suite. Bare legs first; network legs via backend-break.sh (holds the
# shared E2E lock across the outage so other agents cannot navigate away).
#
#   apps/buyer-mobile/.maestro/search/run-all.sh
#
# Exit: 0 all passed, 1 a leg failed, 2 environment.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"

RC=0
step() {
  echo ""
  echo "=== search: $* ==="
  "$@" || { rc=$?; [ "$rc" -gt "$RC" ] && RC=$rc; }
}

step "$ROOT/scripts/e2e-buyer.sh" \
  "$HERE/01-text-search.yaml" \
  "$HERE/02-recent-searches.yaml" \
  "$HERE/03-filters-sort.yaml" \
  "$HERE/04-stores-categories.yaml" \
  "$HERE/05-category-clear.yaml" \
  "$HERE/06-back-restore.yaml" \
  "$HERE/07-race-changes.yaml" \
  "$HERE/10-keyboard.yaml"

step "$HERE/bin/backend-break.sh" destroy \
  "$HERE/setup.yaml" "$HERE/09a-offline-error.yaml" "$HERE/09b-offline-recovery.yaml"

step "$HERE/bin/backend-break.sh" hold \
  "$HERE/setup.yaml" "$HERE/08a-slow-loading.yaml" "$HERE/08b-slow-recovery.yaml"

echo ""
echo "=== search suite done rc=$RC ==="
exit "$RC"
