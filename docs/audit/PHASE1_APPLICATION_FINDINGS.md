# Phase 1 — Per-Application Correctness Findings

**Date:** 2026-11-07 · Audit head: PR #165 HEAD `a689f6a2` (= `origin/master b099ba9f` + 6 fixes). Read-only; no source changed.

**Status: Implemented (Phase 1)**

Evidence classes used: (S) source read with file:line, (M) manifest, (T) test file read/located, (G) git/PR/branch diff, (D) prior audit doc. No command was simulated; no device was touched.

---

## Open PR / merged-work reconciliation (mandatory pre-check, F-common)

Open queue unchanged since Phase 0: **#165 (in progress), #164 (superseded-in-waiting), #166 (.gitignore)**. Merged #151–#163 themes (per `docs/IMPLEMENTATION_STATUS.md` Nov-06 addenda + master log): WS entitlement contract, public image pipeline, push-token ownership, payout destination safety, dispatch store auth, webhook leases, support refund durable claim. **None of these PRs touches buyer checkout's payment-method path** — verified against branch `feat/buyer-checkout-cart-trust-2026-10-30` (0 hits for `paymentMethod|PREPAID` in its buyer-web diff) and against the merged-wave file lists. No finding below duplicates an open or merged fix.

---

## GROUP 1 — Buyer (buyer-web, buyer-mobile) — audited deepest

### F1 · P1 · buyer-web checkout ignores the selected payment method (COD unreachable)
- **Files:** `apps/buyer-web/src/main.ts`
- **Evidence (S):** `checkoutQuoteOptions()` hardcodes `paymentMethod:'PREPAID'` (line 1188). The payment radio writes UI state (`checkoutPaymentMethod`: decl. 287, handler 5288, re-run 5620) and that state is only surfaced to React (5431) — it is never consumed by the checkout/quote payload builder. RadioChoices cod/upi/wallet at 5977–5988.
- **Backend contract (S):** `packages/modules/cart` validators accept `'PREPAID' | 'COD'`; COD tender honoring merged on master (`e6547e90`, warn: value CASH was default-prone before fix); openapi `/cart/quote` + `/cart/checkout` carry the enum.
- **Mobile contrast (S):** buyer-mobile sends the real choice (`CheckoutScreen.tsx:142,284` — `method === 'COD' ? 'COD' : 'PREPAID'`), so only web is broken.- **Root cause:** quote-batch/options builder predates the method selector (`checkoutPaymentMethod` was bolted into React state sharing, then never wired into `checkoutQuoteOptions`).
- **Impact:** buyer-web purchaser cannot order COD; radio is decorative and misleads (upi/wallet imply PSP flows that web does not implement either — web PREPAID runs the mock-confirm dev path, main.ts:1283-1284). In production with the real PSP, buyer-web checkout is missing a Razorpay web seam entirely (no `openRazorpay`-equivalent, no razo JS sdk dep) — captures depend on the mock seam and confirm-route gate (`disableClientConfirm`, merged PR #156) would 403 it.
- **Related work (G):** no open PR; `feat/buyer-checkout-cart-trust-2026-10-30` (72 c. unmerged branch) does not contain the fix; `feat/cod-tender-audit-phase9-*` touches module order (tender fidelity, server side) not this file.
- **Fix (smallest):** in `checkoutQuoteOptions()` return `paymentMethod: checkoutPaymentMethod === 'cod' ? 'COD' : 'PREPAID'`; separately treat upi/wallet as PREPAID-with-labeled-UI until a PSP web seam lands (Phase 2). Add one regression test in `main.test.ts` (jsdom boot harness already stubs fetch) asserting the outgoing quote/checkout body echoes the radio (`COD` when selected).
- **Test requirements:** unit (quote payload), and backend happy-path COD order acceptance already exists (`checkout` route tests + `e6547e90` tender tests).
- **Acceptance:** selecting COD on web produces a `CASH_ON_DELIVERY`-tender order with no PSP row; UPI/wallet produce PREPAID without crashing; previous tests stay green.

### F2 · P2 · buyer-web refresh token silently dropped
- **Files:** `apps/buyer-web/src/main.ts:423` (`applySession(access, _nextRefresh)` — param never read), partner refresh endpoint exists (`/auth/refresh`, used by partner console `apps/restaurant-web/src/login.ts:90`).
- **Impact:** long buyer sessions cannot slide; buyer-web depends on cookie/session lifetime only. Operational, not a security hole.
- **Related:** no branch/PR found touching buyer-web refresh (G).
- **Recommended:** smallest fix = wire the second arg into the token refresher already used for the socket/login path, or document that cookie refresh covers it (needs auth-route read confirmation, Phase 3).

### F3 · P3 · buyer refund visibility is indirect
- **Evidence (S+G):** no buyer-facing call of `payments/refunds` anywhere in buyer apps (greps); refunds are visible only via order status REFUNDED + notifications/timeline; `requestReturn` and `openSupportCase` exist (main.ts:5457–5490).
- **Related:** refund ledger + `GET /payments/refunds` is ADR-045/PR suite merged (W2); buyer UI parity was never scoped.
- **Recommended:** backlog item, not Phase 1 fix.

### Positive buyer guarantees to keep (audited, do not regress)
- Server quote is mandatory and buyer-bound: `POST /cart/quote` (validator `validators.ts:89-99`), single-use marker + 409 `CHECKOUT_QUOTE_USED` reuse of a different payload (`cart/src/routes.ts:512-616`), owner mismatch → 403 (559).
- Web quote cache fingerprint (storeId + items + options + expiry) `main.ts:1208-1216`; in-flight guard 1174/1219; Stage-26 no-auto-charge stock trim 1233-1249; POST-Quote conflict copy 1307-1312.
- Server-amount trust: payment route rejects client `amountPaisa ≠ order.totalPaisa` (`payment/service.ts:144-155`); mobile asserts order-total/payment-amount equality (`domain/checkout.ts:31-55`); idempotency key on payment + order create (`checkout_${order.id}`) `main.ts:984,1283`; duplicate-payment prevention via Idempotency-Key + replay dedupe (`payment/routes.ts:49-65`).
- Support-cancel path fenced to POST /orders/:id/cancel; REFUNDED not PATCHable; DELIVERED only via proof (`order/routes.ts:1259-1292`) — protects buyer money flows.
- buyer tests: boot smoke renders shell under stubbed fetch (`main.test.ts`); lib tests (search/retry/toast/validate/errors/media/maps/preview-payable/orderHelp/labels ~13 files); mobile `CartProvider`/`checkout`/`cartQueue`/`retryingFetch`/`SecureAuthProvider` suites colocated + separate tsx suite (`vitest.tsx.config.ts`).

## GROUP 2 — Restaurant partner (restaurant-web, restaurant-mobile)

- (S) Partner auth: phone→OTP→session, 404 `PARTNER_NOT_REGISTERED` routes to registration (`restaurant-web/src/login.ts:64-87`); refresh rotate 90; revoking logout 98-109; cookie+Bearer dual.
- (S) Board scope safety: never reuse a cached board across auth-scope changes (`order-sync.ts:22-27` — snapshotForScope).
- (S) Server authorization is DB-verified, not JWT-trusted: partner rides `canAccessOrderSecure` → Prisma re-checks `store.partnerId === user.sub` (`order/src/access.ts:189-195`); store-scoped roles require active `Staff` rows (199-217). Status PATCH chain: rider assignment ownership, support-cancel redirect, REFUNDED/DELIVERED fences, role matrix incl menuStore/darkStore floors (`order/src/routes.ts:1241-1300`).
- (S/T) restaurant-mobile: `partner-scope.ts`, `order-ops.ts`, `authz.test.ts`, `sync-state.test.ts`, alerts/ringer/push/KOT/owner-hub/finance-statement all modular with colocated tests.
- **No P0/P1 defect found in sampled traces.** Device QA remains owed (`qa/restaurant-mobile-2026-11/MATRIX.md` all 22 PENDING) and expo-sdk-58-upgrade branch (119 c unmerged) must be supersession-verified in Phase 6 (D+G).

## GROUP 3 — Rider (delivery-app, delivery-mobile, rider-web)

- (S/T) Rider domain is the strongest TS domain: delivery-app ~25 modules with tests (availability-machine, geofence, offer-state, offline-queue, pickup-handover, cod-collect, earnings-trust, shift-attendance, location-cadence…; enforced 90% floor).
- (S) Server side: rider transitions gated on assignment ownership, not token claims (`order/routes.ts:1249-1254`); `deps.assignedRiderOf` mandatory (fail-closed 1251).
- **F4 · P2 (evidence not code defect):** unmerged branch families carry substantial rider work absent from master: `feat/rider-gps-reliability-phase7` (18), `feat/rider-phase1-photo-proof` (67), `rider-error-localization` (37), `rider-shifts-attendance` (15), `rider-kyc-phase5` (16), `feat/rider-phase1-photo-proof` (67), `rider-error-localization` (37), `rider-shifts-attendance` (15), `rider-kyc-phase5` (16), `feat/rider-partner-operational-readiness` (10+9). Per spec these must be traced to merged counterparts or brought into remediation waves deliberately — not silently skipped (G).
- rider-web is a 525-line viewer over delivery-app; 15% floor harness exists (M).

## GROUP 4 — Fulfillment (dark-store ×2, picker ×2)

- (S) picker-web/dark-store-web are vanilla single-entry consoles (`main.ts` 571/1316) with tests; dark-store role surfaces split FLOOR vs OPS tabs via shared `@faltu/utils/ops` (`role-surface.ts`).
- (S/T) picker-mobile: screens/hooks/lib with a11y-role tests.
- **F5 · P3 · dark-store-mobile contains an unreferenced mock client** `src/mock/mockClient.ts/mockData.ts` (grep found no importers). No fake data is reachable until an import proves otherwise — but confirm via build graph and remove/flag in a later cleanup batch (no deletion now).
- Frontend order-source truth remains server; no fallback-to-mock behavior discovered in any fulfillment app.

## GROUP 5 — Manager (manager-web/.manager-mobile)

- (S/M) manager-web: 615-line console, 15% floor. manager-mobile: root `App.tsx` + `src/action-safety.ts` (tests) only — **prime example of a thin shell** (README accompanies). No defect flagged; Phase 5 entitlement work (staff mgmt contract branch unmerged 15c) will set its fate.

## GROUP 6 — Support (support-web, support-mobile)

- (S/T) support-web: 1050-line case console incl case timeline + tests. Backend case model + timeline is W7-merged.
- **F6 · CLOSED (not a defect) — support-mobile manifest drift:** Batch 2 (2026-11-07) verified via recursive grep that `apps/support-mobile` does **not** import `@faltu/utils`, `@faltu/web-tokens`, `@react-native-async-storage/async-storage`, or `react-native-safe-area-context` (zero hits for all four). `SafeAreaView` comes from `react-native` core (`App.tsx`). The manifest already declares every direct import. The original P2 claim was an inference from sibling-manifest parity, not imports (code wins). No manifest/lockfile change required. Evidence: `docs/audit/SUPPORT_MOBILE_DEPENDENCY_AUDIT_2026-11-07.md`.
- dev-login seam is server-gated (404 unless `AUTH_DEV_LOGIN=1`; `dev-login.ts:1-27` documented for the OkHttp cookie-jar CSRF quirk) — acceptable dev affordance, note for release gating.

## GROUP 7 — Admin / supplier (admin-web/admin-mobile, supplier-web/supplier-mobile)

- (S) admin-web: 1390-line ops console + fleet map (sections lib, tests). Admin privilege surface reviewed in Phase 5 route sweep; nothing new this phase.
- (S) Supplier: server-side store-authorization requirements are already tracked as P0 #124 + over-receipt P1 #126; APP-side web (528) / mobile (thin) are intake surfaces. Branches `integrity-supplier-*` (55/46/9) must be supersession-checked during that remediation (G).
- Expo `android/` native project exists for 7 of 9 mobile apps — **missing: manager-mobile, supplier-mobile** → those two cannot claim Android build readiness even as shells (M+FS).

---

## Readiness summary (per application, honest ladder)

| Application | Implemented | Tested | Integrated | Release-ready |
|---|---|---|---|---|
| buyer-web | ✅ | ⚠ 15% floor + boot smoke | ✅ (dev PSP only) | ❌ F1 + real-PSP seam |
| buyer-mobile | ✅ | ⚠ tsx suite local | ✅ | ❌ device evidence pending |
| restaurant-web/-mobile | ✅ | ⚠ | ✅ | ❌ device matrix 0/22 |
| delivery-app/-mobile | ✅ | ⚠ 90% floor (domain) | ✅ | ❌ GPS/proof/device |
| rider-web | ✅ | ⚠ 15% | ⚠ | ❌ |
| dark-store-web/-mobile | ✅ | ⚠ | ✅ | ❌ (F5 hygiene) |
| picker-web/-mobile | ✅ | ⚠ | ✅ | ❌ |
| manager-web | ✅ | ⚠ 15% | ⚠ | ❌ |
| manager-mobile | ⚠ thin | ⚠ | ❌ | ❌ (no android/) |
| support-web | ✅ | ⚠ 15% | ✅ | ❌ privileged-action gates |
| support-mobile | ⚠ | ⚠ | ❌ | ❌ (F6 closed — not a defect) |
| admin-web | ✅ | ⚠ | ✅ | ❌ |
| admin-mobile | ⚠ thin | ⚠ | ❌ | ❌ |
| supplier-web/-mobile | ⚠ thin (+ P0 #124 server) | ⚠ | ⚠ | ❌ |

Blocking CI: #54 (runner) prevents any tested→CI-verified promotion for every row.
