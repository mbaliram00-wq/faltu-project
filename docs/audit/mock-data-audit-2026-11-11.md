# Mock-data audit — 2026-11-11

**Status:** Partial — defects in the two demo datasets fixed and verified; product-level
inconsistencies (geo, compliance state, demo price policy) are listed for owner decision.

Scope: every dataset the running system can serve as "demo truth" — the dark-store
mobile mock dataset (`apps/dark-store-mobile/src/mock/`), the Postgres/Redis seed
(`packages/db/prisma/seed.ts` + `seed-ids.ts`), the e2e fixture scripts
(`scripts/demo-e2e-fixtures.mjs`, `scripts/demo-e2e.mjs`) and the buyer surfaces (`apps/buyer-web`, `apps/buyer-mobile`, `apps/buyer-app`). `packages/modules/payment/src/mock-psp.ts`
is a webhook-signing seam, not a dataset — no data defects.

## Fixed and verified

| # | Sev | Finding | Fix | Evidence |
|---|---|---|---|---|
| M1 | P1 | Mock order `totalPaisa` was the item sum only. The real order contract is `totalPaisa = subtotal + deliveryFee` (free above the city threshold) — the mock store advertised ₹29 / free-above-₹199 but no mock order ever included a fee, so every mock total was a value the API can never return. | `mockData.ts` mirrors `applyDeliveryFee` (`orderTotalPaisa`), applied in `buildOrder` and after substitution. | `apps/dark-store-mobile/src/mock/mockData.test.ts` (fee rule per order) |
| M2 | P1 | Mock order timeline emitted a single `CREATED → <current status>` event — e.g. `CREATED → DELIVERED` — an edge the canonical graph does not allow. The UI renders this as the order history, so the mock taught an illegal audit trail. | `mockData.ts` mirrors `packages/modules/order/src/state-machine.ts` (`TRANSITIONS`, `canTransition`, `statusPath`); `mockClient.getOrderTimeline` emits only legal edges, spread across the order's lifetime. | `mockData.test.ts` (every event pair legal; last event == order status) |
| M3 | P2 | Mock `transitionOrderStatus` accepted any status string, so the mock could put an order in a state the server rejects (409). | Mock now guards the edge with the same canonical graph and throws `illegal transition <from> → <to>`. | `mockData.test.ts` (delivered → picking rejected) |
| M4 | P1 | The ads "demo campaign" was written to Redis (`faltu:ads:campaign:*`, `ads:brand`, `ads:cat`, `ads:kw`) — a shape no reader uses. The ads module reads campaigns from Postgres (`prisma.adCampaign`) and counters from `faltu:ads:count:{id}:{impression,click}`; with no campaign row the buyer feed never showed a sponsored slot. | Seed writes a real `AdCampaign` row (storeId, productId, bidPaisa 500, status ACTIVE) plus the two counter keys the monolith reads (impression 100 / click 5 → relevance 0.05 → score 25 > 0). | seed run against the dev DB: `adCampaign rows: [{…,"bidPaisa":500,"status":"ACTIVE"}]`; Redis `faltu:ads:count:…:impression` = 100 |
| M5 | P1 | Seed wrote demo data for modules that no longer exist (`gourmet`, `bnpl`, `pharmacy`/`rx`, `kitchen`, `subscriptions`) and for `supplier` (Prisma-backed module, Redis key unread). The rows looked like live platform data and were not readable by any route. The stale `gourmet` overlay also priced Toned Milk at ₹156.25 — above the product MRP. | Removed those writes from the seed and added a one-shot `DEL` of the keys the seed used to own, so the dev Redis stops carrying fake state. | seed log `kv: seeded ratings/ads-counters/images (stale module keys removed)`; Redis `faltu:kitchen:*` / `faltu:gourmet:*` → nil |
| M6 | P2 | Seeded `Toned Milk 1L` was ₹125 (MRP ₹135) — ~1.7× the market band (Amul Taaza Toned 1 L MRP ₹75) and 2× the ₹66 the dark-store mock charges for the same litre. Variant rows were consistent with each other but not with reality. | Seed now prices the milk variant group at ₹66/L (500 ml ₹33, 1 L ₹66, 2 L ₹132) with MRPs ₹38 / ₹75 / ₹145; `SEED.product2PricePaisa` 12500 → 6600 in `seed-ids.ts` and in `scripts/demo-e2e.mjs` (the script keeps its own copy of the seed constants). Docs that quote the seeded price updated (`docs/audit/restaurant-e2e-plan.md`, `docs/research/ai-plan-ux-research.md`). | seed run + query: `Toned Milk 1L 6600/7500`, `2L 13200/14500`, `500ml 3300/3800` |

## Not fixed — needs an owner decision

| # | Sev | Finding | Why it was not changed | Options |
|---|---|---|---|---|
| N1 | P1 | The demo geography is not Bihar. `DEFAULT_CITIES` ships `gurgaon` + `bangalore`; the demo store is "Gurgaon Sector 29" (28.4595, 77.0266) and the same anchor is hardcoded in `apps/backend/monolith/src/server.ts` (`storeAnchor`, `SURGE_ANCHOR_CITY`), `apps/admin-web/src/fleet-map.ts`, `apps/buyer-mobile/src/utils/deliveryFee.ts`, `apps/buyer-web` city switcher and `packages/modules/cart` default. AGENTS.md scopes the product to Bihar-first. | The city slug is part of the published HTTP contract (`GET /config/cities/{slug}`, `citySlug` on cart/quote) and the city set drives serviceability, fees and SLA. Moving the demo to Patna is a product decision with a contract change, not a mock-data fix, and it needs owner approval. | (a) approve a Patna/Bihar default city set and migrate seed coordinates + the hardcoded anchors; (b) keep Gurgaon as the code default and treat Bihar as a runtime Redis city overlay (`faltu:config` city keys) — no code contract change. |
| N2 | P2 | `Store.state` defaults to `KARNATAKA` (Prisma schema) while the demo store's address is Gurgaon (Haryana) and `packages/modules/compliance` implements only the Karnataka gig-worker welfare rates. The compliance state union in `docs/GIG_WORKER_COMPLIANCE.md` lists KARNATAKA/RAJASTHAN/BIHAR/JHARKHAND/TELANGANA — not Haryana — and the store's state is read for every welfare accrual. | Setting the demo store's state changes which welfare scheme the demo books against; Haryana has no such act, and the module only prices Karnataka. Fixing it properly means either migrating the demo to a supported state (tied to N1) or making the compliance rates per-state. | Decide with N1: demo store state follows the demo city, and `WELFARE_FEE_PAISA` becomes a per-state table before any non-Karnataka state is used. |
| N3 | P2 | Seeded `Amul Cheese 200g` is ₹50 (MRP ₹55) against a market price of ~₹130 for a 200 g cube. The price is tuned so the substitution smoke stays inside the 1.3× cap against ₹45 butter (`SUBSTITUTE_PRICE_MULTIPLIER`), so it cannot be corrected without breaking that demo. | The substitution demo is a load-bearing e2e path (`scripts/demo-e2e.mjs`, `docs/audit/restaurant-e2e-plan.md`). | Seed a market-priced substitute SKU (e.g. a smaller pack priced ≤ 1.3× the original) and repoint the substitution smoke at it; the shortcut is now recorded in `seed-ids.ts`. |
| N4 | P2 | Seeded `Amul Butter 100g` is ₹45 (MRP ₹50) against a market price of ~₹52–58. | The value is published in `docs/API.md` (2 places) and asserted by 12 Maestro flows (`₹45`, `₹90`, `₹140`, `₹169`) plus `scripts/demo-e2e.mjs`. Correcting it is a coordinated price change across docs, e2e fixtures and flows, not a mock-data edit. | Change the seeded price and update `docs/API.md`, `scripts/demo-e2e.mjs` and the Maestro assertions in one pass. |
| N5 | P3 | `apps/buyer-web` and `apps/admin-web` still call `GET /gourmet/section` and `POST /gourmet/curate`; no backend route serves them (the gourmet module was removed). The buyer "Gourmet" button therefore 404s. | Frontend/backend contract drift, not mock data — removing the buttons is a product-UI decision. | Drop the gourmet controls, or restore the module behind the same seed data that was just removed. |
| N6 | P3 | The buyer-web "Dev tools" panel (dev-login, JWT paste, CSRF test) is rendered unconditionally, so it ships in the production bundle. The server gate is real (`POST /auth/dev-login` → 404 unless `AUTH_DEV_LOGIN=1`), so it is UI hygiene, not an open door. | Splitting a dev-only panel out of the 6.5k-line shell is a UI refactor, not a mock-data fix. | Hide the panel behind `import.meta.env.DEV` (the shell already reads `import.meta.env` for the API base URL). |

## Buyer surfaces — `apps/buyer-web`, `apps/buyer-mobile`, `apps/buyer-app`

The buyer apps are mostly honest: prices, delivery fees, ETA ranges, ratings, stock
badges, "Sponsored" badges, the assistant plan and the mobile offers screen all read
the API. The defects were in the buyer-web vanilla shell (`apps/buyer-web/src/main.ts`),
which carried its own copy of the offer data.

| # | Sev | Finding | Fix | Evidence |
|---|---|---|---|---|
| B1 | P1 | The offers panel rendered a hardcoded table of 5 promos whose text contradicted the server's promo set: `WELCOME20` "20% off on first order (max ₹100)" vs the real fixed ₹20 off above ₹50; `FREEDEL` "free delivery above ₹199" vs real "any order"; `SAVE50` "₹50 off above ₹500" vs real "above ₹100"; `PCT10` "10% instant discount with HDFC cards" (the HDFC claim is invented); `COMBO20` — a code that does not exist at all. Buyers were offered coupons the platform cannot honour. | The shell now loads the real promos from `GET /config/promos` (`client().listPromos()`, the same source `apps/buyer-mobile` uses) and renders each code with the server's own description and minimum cart. Empty list → "No offers right now". | `apps/buyer-web/src/promo-offers.test.ts` |
| B2 | P1 | The checkout "Available offers" hints (`FIRST100 — ₹100 off`, `SAVE10 — 10% off`) and the promo chip row (`FIRST100`, `SAVE10`, `FREEDEL`) pointed at codes the server does not know — applying them fails at checkout. | Both lists are now built from the loaded promos; empty → "No offers right now". | `promo-offers.test.ts` |
| B3 | P2 | When `GET /config/cities` failed, the city selector fell back to a hardcoded `<option value="gurgaon">Gurgaon</option>` — presenting a city the platform may not serve, and contradicting the React shell in the same app, which shows "No cities loaded". | The fallback is now `<option value="">No cities loaded</option>`. | `promo-offers.test.ts` |
| B4 | P3 | The offers panel had a category row (`Bank Offers`, `First Order`, `Combo Deals`, …) over a taxonomy the promo data does not have, and its handler only restyled the button — it never filtered anything. | Removed the category row and its no-op handler; the panel lists the real promos. | — |
| B5 | P3 | `apps/buyer-mobile/src/screens/SearchScreen.tsx` named its static discover-state shortcuts `SEARCH_TRENDING` — a behavioural claim over a hardcoded list. The UI never labels them as trends. | Renamed to `SEARCH_SUGGESTIONS` with a comment stating they are not live trend data. | — |

Checked and found clean (no change needed): delivery fee/free-delivery threshold
(`utils/deliveryFee.ts` reads `GET /config/cities/:slug`), cart totals fallback
(all zeros with `feeKnown: false`), product badges (`lib/product-badges.ts` renders
only a real "Sponsored" signal), ETA range (`buyer-app/src/eta-range.ts` renders "—"
when unknown), assistant plan (retrieves real catalog products and enforces the plan
against them), mobile offers screen + offer chip copy (real `PromoCode.description`),
payment path (client-side confirm only runs when the server returned no Razorpay
order, and the boot guard refuses a mock PSP in production), dev login (server-side
`AUTH_DEV_LOGIN` gate, mobile also requires `__DEV__`).

## Verification performed

- `pnpm verify` — PASS (exit 0): build:packages, typecheck, `vitest run --coverage` (314 files / 3366 tests, 1 skipped), buyer-mobile tsx tests (14 files / 119 tests), lint, full build, workspace/API-contract/env-docs/hook-order/docs/migration-chain checks (PASS=192 FAIL=0).
- `pnpm --filter @faltu/dark-store-mobile build` (tsc) and `tsc --noEmit` on `packages/db/prisma/seed*.ts` — clean.
- `eslint packages/db/prisma/seed.ts packages/db/prisma/seed-ids.ts` — clean (the mobile app tree is eslint-ignored).
- `pnpm db:seed` executed against the local compose Postgres/Redis; ad campaign row, milk prices, ads counters, image metadata and stale-key deletion verified by direct query.
- Not run: `pnpm test:integration` (needs a disposable `TEST_DATABASE_URL`), Maestro device flows, `pnpm demo:e2e` against a live monolith.
