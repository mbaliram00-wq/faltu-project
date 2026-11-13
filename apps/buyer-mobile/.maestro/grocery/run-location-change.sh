#!/usr/bin/env bash
# Location leg — pins the emulator GPS to Gurgaon and pre-grants location
# permission so AddressPicker's add-form gets a serviceable fix with no
# permission dialog. Restores permission denial + default GPS afterwards.
# Exit: passthrough of e2e-buyer.sh.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
SERIAL="${E2E_DEVICE:-$(adb devices | awk '/^emulator-/{print $1; exit}')}"
GEO_LOOP=""

restore() {
  [ -n "$GEO_LOOP" ] && kill "$GEO_LOOP" >/dev/null 2>&1 || true
  [ -n "$SERIAL" ] && adb -s "$SERIAL" shell pm revoke app.faltu.buyer android.permission.ACCESS_FINE_LOCATION >/dev/null 2>&1 || true
}
trap restore EXIT

[ -n "$SERIAL" ] || { echo "no emulator for location leg" >&2; exit 2; }
adb -s "$SERIAL" shell settings put secure location_mode 3 >/dev/null 2>&1 || true
adb -s "$SERIAL" emu geo fix 77.0300 28.4600 >/dev/null 2>&1 || true
adb -s "$SERIAL" shell pm grant app.faltu.buyer android.permission.ACCESS_FINE_LOCATION >/dev/null 2>&1 || true
adb -s "$SERIAL" shell pm grant app.faltu.buyer android.permission.ACCESS_COARSE_LOCATION >/dev/null 2>&1 || true
# One-shot geo fixes are dropped while the GNSS provider is stopped (no
# client listening yet), so requestLocation() in the flow timed out on
# last-known=null. Keep pushing a fix for the duration of the run; the
# provider consumes the next one the moment expo starts the request.
(
  while :; do
    adb -s "$SERIAL" emu geo fix 77.0300 28.4600 >/dev/null 2>&1
    sleep 1
  done
) &
GEO_LOOP=$!

# Leftover "E2E Test Pin" from a crashed run poisons the flow: the card
# text matches every "E2E Test Pin" wait and duplicate labels stack up.
# The flow's own cleanup only runs on the success path — pre-clean here.
BUYER="${E2E_BUYER_ID:-${EXPO_PUBLIC_E2E_BUYER_ID:-11111111-1111-4111-8111-111111111111}}"
BASE="${API_URL:-${E2E_API_BASE:-http://localhost:3000}}"
export API_URL="$BASE"
node "$ROOT/scripts/local-test-target-guard.mjs" "$BASE" E2E_API_BASE || { echo "unsafe E2E API target" >&2; exit 2; }
TOKEN=$(curl -sf -X POST "$BASE/auth/dev-login" -H 'content-type: application/json' \
  -d "{\"userId\":\"$BUYER\"}" | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])') || {
  echo "location leg: buyer dev-login failed" >&2; exit 2; }
for id in $(curl -sf "$BASE/cart/pins" -H "Authorization: Bearer $TOKEN" \
  | python3 -c 'import sys,json;[print(i["id"]) for i in json.load(sys.stdin)["items"] if i["label"]=="E2E Test Pin"]'); do
  curl -sf -X DELETE "$BASE/cart/pins/$id" -H "Authorization: Bearer $TOKEN" >/dev/null || true
done

# Not exec: exec would discard the EXIT trap (restore + geo-loop kill).
"$ROOT/scripts/e2e-buyer.sh" "$HERE/location-change.yaml"
rc=$?
exit "$rc"
