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
  auth/ home/ search/ grocery/ food/ cart/ payment/ ui/ voice/
  address/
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
| `grocery/run-all.sh` `food/run-all.sh` | stock fixtures (grocery also chains visual / buy-again / location wrappers) |
| `grocery/run-buy-again.sh` | city hours 00:00–23:59 (COD checkout blocked 23:30–07:00) |
| `grocery/run-location-change.sh` | emulator `geo fix` + `pm grant` location permission; leaves serviceable Gurgaon coords — run last |
| `grocery/run-visual.sh` | font_scale 1.3 + `uimode night yes` |
| `cart/run-no-address.sh` | pin-clear |
| `cart/run-oos-line.sh` | stock 0 **after** seeding the line (`E2E_NO_CLEAR=1` on phase 2 — the runner's per-flow clear would wipe it) |
| `cart/run-rapid-qty.sh` | post-run server qty assert (`cart/check-qty.mjs`) |
| `cart/run-visual.sh` | font_scale 1.3 + `wm size` 960x1706/1236x2751 (traps restore baseline 1080x1920) |
| `address/run-large-font.sh` | 1.8× system font, checkout → saved Home address (`address-saved-home`) → checkout; restores the original emulator font scale |
| `address/run-gps-permission-denied.sh` | denies location permission for this isolated flow; picker explains the failure and keeps manual/saved-address actions reachable |
| `address/run-empty-address-book.sh` | requires a unique buyer created with `fresh-account`; asserts the empty address-book state and the manual add path |
| `payment/run-all.sh` | city hours 00:00–23:59 + wrapper asserts (upi/cancel status, duplicate +1 count, upi-failed checkout→webhook→CANCELLED+stock) |
| `search/run-all.sh` | `backend-break.sh` destroy + hold |
| `home/run-error-recovery.sh` | monolith down |

`voice/` runs plain (no wrapper): `scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/voice` —
6 flows (real mic permission + real ASR start; transcripts via the `__DEV__` seam;
home-row entry included).
See `docs/apps/buyer-voice.md` for the capability matrix.

## Fixtures / test-data policy

- Default buyer: seed account `11111111-1111-4111-8111-111111111111`; the runner clears only its cart per yaml, not order/address/session history. Do not treat this as full account isolation.
- For a run-scoped buyer, create one with `node scripts/e2e-fixtures.mjs fresh-account <tag>`, then restart Metro with `EXPO_PUBLIC_E2E_BUYER_ID=<userId>` and run the suite with `E2E_BUYER_ID=<userId>`. The dev-login control uses this id only under `__DEV__`; without it, the seeded buyer remains the fallback.
- For a deterministic address-book fixture, run `E2E_BUYER_ID=<userId> node scripts/e2e-fixtures.mjs seed-home-pin`. This clears only that local E2E buyer's pins and creates one `Home` pin in the seeded Gurgaon demo serviceability zone, with a long locality/landmark label for text-wrap checks. It is a local test fixture, not a Bihar serviceability test or a real address.
- `smoke.yaml` (and device flows that assert Home shelves after a cold launch) requires the seeded `Home` pin (`seed-home-pin`): location is session-local and the flow heals it only when `Set delivery location` is shown.
- Large-font run with a fresh buyer: create the buyer, run `seed-home-pin`, restart Metro with `EXPO_PUBLIC_E2E_BUYER_ID=<userId>`, then run `E2E_BUYER_ID=<userId> apps/buyer-mobile/.maestro/address/run-large-font.sh`.
- Empty-book run: create a new buyer with `fresh-account`, restart Metro for that user, then run `E2E_BUYER_ID=<userId> apps/buyer-mobile/.maestro/address/run-empty-address-book.sh`. This flow intentionally does not seed a pin.
- GPS-denied run: after backend/Metro/device preflight, run `apps/buyer-mobile/.maestro/address/run-gps-permission-denied.sh`. It mutates emulator location permission state; re-grant it in Android Settings before running location-success flows.
- These mutating fixtures are protected by the local-target guard. Do not point them at production or a live customer environment.
- The runner and mutating fixtures validate `API_URL` / `E2E_API_BASE`: local targets are allowed; remote test targets require `ALLOW_REMOTE_E2E_TARGETS=yes`; `NODE_ENV=production` is always rejected.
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
| `home-search-entry` `home-voice` | home search row → Discover / mic → Discover + auto-listen |
| `home-delivery-context` | city-level `Delivering in … · ₹N delivery` line (minutes live on the location-bar subtitle) |
| `home-hero-<slide-id>` | hero slide (`store-<id>`, `promo-grocery`, `promo-savings`) — no auto-advance, swipe `from:` the id |
| `home-cuisine-rail` `home-cuisine-<name>` | food cuisines chip row / chip |
| `home-feed` `home-compact-switch` | food For-you feed / floating service twin |
| `search-input` `search-clear` | Discover search field / clear |
| `auth-dev-login` | "Continue as seed buyer (dev)" |
| `product-card` `product-<uuid>-{add,inc,dec,qty}` | home/listing tiles |
| `product-add-to-cart` `product-quantity-{increase,decrease,value}` | product detail |
| `product-favorite` `product-detail-stock` `product-cta-hint` | PDP heart / stock badge / blocked-CTA caption |
| `product-variant-<uuid>` `product-gallery-dot-<n>` | PDP pack-size chip / gallery dot (gallery only when `images[]` > 1) |
| `category-back` `category-list-back` `product-detail-back` `restaurant-back` | stack backs |
| `menu-item-<id>` `restaurant-card` | food |
| `restaurant-status` | restaurant open/closed/unknown state |
| `restaurant-delivery-checking` `restaurant-delivery-unavailable` `restaurant-delivery-unverified` | selected-address outlet check states (only when a delivery pin exists) |
| `sticky-cart-bar` | View Cart bar |
| `cart-item` `cart-item-inc` `cart-item-dec` `cart-checkout` `cart-to-pay` | cart |
| `cart-promo` `cart-promo-status` `cart-blocker` `cart-load-error` `cart-item-oos` `cart-item-remove` | cart promo / stock gate / error banner |
| `checkout-address` `checkout-payment` `checkout-place-order` | checkout |
| `address-saved-home` `address-saved-<id>` | saved delivery address selection |
| `checkout-coupon` `checkout-error` `checkout-promo-status` | checkout promo input / error message / preview |
| `checkout-tip` `checkout-payment` | checkout tip preset chips / payment chips |
| `order-confirmation` `order-track` | order success |
| `order-card` `order-cancel` `orders-count` | orders list card / cancel / header count |
| `order-tracking` | order tracking root |
| `dialog-clear-cart` | store-switch confirm |
| `voice-mic` `voice-panel` `voice-stop` `voice-retry` `voice-dismiss` `voice-confirm` `voice-low-confidence` `voice-denied` `voice-error` | voice panel states |
| `voice-test-seam` `voice-test-partial` `voice-test-final` `voice-test-final-low` `voice-test-nospeech` | `__DEV__` voice test seam (never in release) |

## Known quirks

- Metro LogBox banner overlays the dock on cold launch — guarded `(92%,90%)` tap.
- Address/location font scaling is exercised by `address/run-large-font.sh` → `address/large-font.yaml`; it enters address selection from Checkout and uses the seeded Home pin. Review screenshots on-device because source/unit tests cannot prove layout fit. The wrapper intentionally targets an Android emulator and restores its original font scale.
- `apps/buyer-app` in planning docs is a TypeScript domain shell, NOT the UI app.
- NetworkBanner reports Faltu API reachability, not device-wide internet state. A failed health probe is shown as "Can't reach Faltu right now"; use a separate native connectivity provider if the UI must distinguish device connectivity from backend/DNS failures.
- Loading-skeleton determinism is BLOCKED—ENV.
- Permission flows: bare `launchApp` **re-grants** revoked runtime permissions — denied flows must be self-contained (never run a preamble with its own `launchApp`). Android deny button id varies: `permission_deny_button` vs `permission_deny_and_dont_ask_again_button` — guard both, and tap fast (Maestro's dialog automation may auto-GRANT otherwise).
- Offline cart E2E is still BLOCKED—ENV (no reliable network cut on the emulator). Unit tests now cover persistent FIFO replay, first-network-failure stop, original add idempotency-key preservation, permanent rejection handling, and concurrent replacement safety.
- The search outage fake returns a non-authenticating sentinel token; it does not contain or sign with the monolith JWT secret.
- Flaky? Classify FAIL—TEST / FAIL—PRODUCT / BLOCKED—ENV / FLAKY. Don't weaken asserts.

## CI

`.github/workflows/e2e-mobile.yml` — `workflow_dispatch` smoke (`scripts/e2e-buyer.sh` → `smoke.yaml`). Local truth = `run-all.sh`.
