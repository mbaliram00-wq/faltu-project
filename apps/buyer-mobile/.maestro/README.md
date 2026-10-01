# Buyer app E2E — architecture (Maestro)

**Status: Implemented**

## Why Maestro

- Maestro 2.10.0 is the only runner wired into this environment (CLI + MCP);
  Detox would need native rebuilds per change and has no existing setup.
- Flows run against the **Expo dev build on a booted Android emulator** talking
  to the **local monolith** (`:3000`) via `adb reverse` — the same stack `make dev` starts.
- No Firebase Emulator: the Buyer backend is Express/Prisma/Redis (dockerized).
  "Controlled test backend" = local monolith with `AUTH_DEV_LOGIN=1`.

## Layout

```text
apps/buyer-mobile/.maestro/
  smoke.yaml dev-data.yaml cart-visual.yaml
  run-all.sh            # full regression (suites serial — one emulator)
  auth/ home/ search/ grocery/ food/ cart/ payment/ ui/
scripts/e2e-up.sh       # idempotent env restore (docker + emulator + metro + adb)
scripts/e2e-buyer.sh    # preflight + lock + per-flow cart reset + artifacts
scripts/e2e-fixtures.mjs
e2e-artifacts/<stamp>/
```

## Running

```bash
scripts/e2e-up.sh                                      # after reboot / env death
scripts/e2e-buyer.sh                                   # smoke.yaml (CI default)
scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/auth   # one workstream
apps/buyer-mobile/.maestro/run-all.sh                  # full regression
FLOWS_TAG=smoke scripts/e2e-buyer.sh                   # tag filter
```

Exit: 0 = all passed; 1 = flow failure (`e2e-artifacts/<stamp>/`); 2 = env.

One emulator. The runner `flock`s `/tmp/faltu-e2e.lock` and resets the seed
cart **inside the lock, before every yaml**. Passing many files to one
`e2e-buyer.sh` call is the fast path (one preflight, one lock). Wrappers that
stop the backend (`search/bin/backend-break.sh`, `home/run-error-recovery.sh`)
hold that lock for the whole outage — do not background them.

Directory expansion skips `_*.yaml`, `shared/` preludes, and orchestrated
flows (stock / hours / pin-clear / backend-break). Those run via:

| Wrapper | Why |
|---|---|
| `grocery/run-all.sh` `food/run-all.sh` | stock fixtures |
| `cart/run-no-address.sh` | pin-clear |
| `payment/run-all.sh` | city hours 00:00–23:59 + wrapper asserts (upi/cancel status, duplicate +1 count) |
| `search/run-all.sh` | `backend-break.sh` destroy + hold |
| `home/run-error-recovery.sh` | monolith down |

## Fixtures / test-data policy

- **Seed buyer** `11111111-1111-4111-8111-111111111111` — cart cleared per yaml (`DELETE /cart/`).
- **Fresh accounts**: `node scripts/e2e-fixtures.mjs fresh-account <tag>`.
- Never real payment credentials. `AUTH_DEV_LOGIN=1` (compose default), `EXPO_PUBLIC_DEV_LOGIN=1`.
- Service mode + auth session persist across flows — each flow pins Grocery/Food and signs in itself. Never `tapOn: "Home"` (pin label collision) — use `id: tab-home`.

## Selector policy

1. `id:` testID first (`testID` → Android resource-id).
2. Exact visible text second (`visible:` is full-string regex; `a|b` ok).
3. Coordinates only as guarded fallback (LogBox banner).

| testID | element |
|---|---|
| `tab-home` `tab-search` `tab-cart` `tab-orders` `tab-profile` | bottom tabs |
| `home-service-food` `home-service-grocery` | service switcher pills |
| `home-search-entry` | home search row → Discover |
| `search-input` `search-clear` | Discover search field / clear |
| `auth-dev-login` | "Continue as seed buyer (dev)" |
| `product-card` `product-<uuid>-{add,inc,dec,qty}` | home/listing tiles |
| `product-add-to-cart` `product-quantity-{increase,decrease,value}` | product detail |
| `category-back` `category-list-back` `product-detail-back` `restaurant-back` | stack backs |
| `menu-item-<id>` `restaurant-card` | food |
| `sticky-cart-bar` | View Cart bar |
| `cart-item` `cart-item-inc` `cart-item-dec` `cart-checkout` | cart |
| `checkout-address` `checkout-payment` `checkout-place-order` | checkout |
| `checkout-coupon` `checkout-error` | checkout promo input / error message |
| `order-confirmation` `order-track` | order success |
| `order-card` `order-cancel` `orders-count` | orders list card / cancel / header count |
| `order-tracking` | order tracking root |
| `dialog-clear-cart` | store-switch confirm |

## Known quirks

- Metro LogBox banner overlays the dock on cold launch — guarded `(92%,90%)` tap.
- `apps/buyer-app` in planning docs is a TypeScript domain shell, NOT the UI app.
- NetworkBanner always "No internet" in the emulator (out of scope).
- Loading-skeleton determinism is BLOCKED—ENV.
- Flaky? Classify FAIL—TEST / FAIL—PRODUCT / BLOCKED—ENV / FLAKY. Don't weaken asserts.

## CI

`.github/workflows/e2e-mobile.yml` — `workflow_dispatch` smoke (`scripts/e2e-buyer.sh` → `smoke.yaml`). Local truth = `run-all.sh`.
