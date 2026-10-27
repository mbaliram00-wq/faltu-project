# Rider mobile audit & hardening — 2026-10-24

**Status:** Partial — client-side fixes landed and verified on a physical device. Server-side proof gate + keyed COD ledger closed. Photo proof client flow wired to the authorized upload route (feature-gated, default off). Pickup handover client domain helpers added. Still open: customer-contact endpoint, partner-app pickup-code display, on-device photo upload verification.

**Scope:** `apps/delivery-mobile` (Expo 54 / RN 0.81, 4 tabs + 3 overlays) and `apps/delivery-app` (headless domain lib it consumes). Backend inspected read-only *in this audit*: `packages/modules/order`, `packages/modules/dispatch`. The backend fixes it identified are recorded separately in the integrity audit.

**Evidence classes used below:**

- **Verified** — read in code at the cited line, or observed in a command output.
- **Inferred** — follows from code but was not measured (perf, real GPS).
- **Open** — gap still present in the code as of this commit.

---

## 1. Screen and navigation map

The shell is deliberately four tabs, not six: surfaces that are empty most of the day are pushed over the tabs instead of occupying the bar (`App.tsx:1-10`, `:63-105`).

| # | Rider surface | Entry | Implementation |
| --- | --- | --- | --- |
| 1 | Sign in / onboarding | unauth boot | `AuthGate` — phone OTP, dev sign-in, token paste; boot splash while a stored token validates (`App.tsx:155-190`) |
| 2 | Home / availability | tab `home` | online toggle, week earnings snapshot, location + background-permission cards, active-delivery hero |
| 3 | Incoming offer + countdown | tab `offers` | 30 s offer, countdown chip + progress bar, accept/decline, offline gate (`screens.tsx:580-640`) |
| 4 | Pickup navigation | overlay `deliver`, phases `ASSIGNMENT`/`TO_PICKUP`/`AT_PICKUP` | maps deep link to store anchor, "arrived at store", "picked up" (`screens.tsx:848-857`) |
| 5 | Active delivery navigation | overlay `deliver`, phases `PICKED_UP`/`IN_TRANSIT` | maps deep link to drop pin, COD collection, report-problem picker |
| 6 | Delivery OTP / proof | overlay `deliver` at `AT_DELIVERY` | `DeliveryProofSheet` modal: request code → OTP → complete; code-less completion behind confirm (`screens.tsx:688-780`, `:1210-1223`) |
| 7 | Completed / failed / cancelled | terminal phase card | status + earnings summary; failed flow requires a reason code |
| 8 | Earnings / incentives / COD / settlement | tab `earnings` | settled net, pending payout, COD ledger, settlement trust states (`screens.tsx:1228+`) |
| 9 | Support / incident | overlay `support` from Profile | case list + create, SOS call row |
| 10 | Profile / language / permissions | tab `profile` | EN/HI switch (Bhojpuri disabled), notification prefs, permissions summary, sign-out confirm |

Navigation rules: Android back closes the overlay before the tab (`App.tsx:127-135`); an accepted offer or notification deep-link selects the order and pushes the delivery overlay (`App.tsx:117-125`, `:194-201`).

---

## 2. Findings, severity ranked

### P0 — money or delivery truth at risk

**P0-1 · A rider could be shown "delivered" for an order the server never recorded.**
`transition()` queued any offline failure and set an optimistic status. Outcome transitions (`DELIVERED`, `FAILED_DELIVERY`, `RETURNED`) are not safe to queue: the rider stops chasing a live order, and the queue may never drain. **Fixed** — outcome transitions now fail loudly with `COMPLETION_NEEDS_NETWORK`; only non-terminal steps queue (`useRiderData.ts:622-665`, `delivery-phase.ts:55-62`, `error-copy.ts:41-46`).

**P0-2 · Proof of delivery was bypassable from the primary CTA.**
The footer primary action at `AT_DELIVERY` called `transition(order,'DELIVERED')` directly (`nextAction` → `COMPLETE_DELIVERY`); the in-page proof card was secondary. A rider could complete with no code. **Fixed client-side** — the footer primary now opens `DeliveryProofSheet`; the code is the primary path, and "complete without code" sits behind a `ConfirmDialog` (`screens.tsx:874-893`, `:688-780`). **Also fixed server-side** — see P0-4.

**P0-3 · Ambiguous COD failure could double-record cash.**
`collectCod` adds the amount server-side. On a timeout the client retried blindly, so a collect that had landed was recorded twice. **Fixed client-side** — on a network-ambiguous failure the app re-reads the COD view and treats a changed `collectedPaisa` as success (`useRiderData.ts:712-748`, `cod-collect.ts:30-45`). **Also fixed server-side** — see P0-5.

**P0-4 · Server accepted `IN_TRANSIT → DELIVERED` with no proof. Fixed (backend).**
`state-machine.ts:12` allows the edge while the status route never required a `DeliveryProof`. Now enforced inside `repository.updateOrderStatus`'s transaction, so every caller (status route, proof endpoint, ops tooling) hits it: no `VERIFIED` proof → **409 `PROOF_REQUIRED`**. `RETURN_REQUESTED → DELIVERED` is exempt (already delivered once). Evidence: `packages/modules/order/src/repository.ts:636-646`; tests `order.test.ts:755-775` + journey J4. Residual: PHOTO/SIGNATURE proof is rider self-attestation — see the integrity audit.

**P0-5 · COD collection was additive and non-idempotent. Fixed (backend).**
`POST /orders/:id/cod/collect` now **requires** an `Idempotency-Key`. A durable `CodCollection` ledger (`@@unique([orderId, idempotencyKey])`) is written before the order update, so a retry replays the committed row instead of adding cash; the same key with a different amount is **409 `IDEMPOTENCY_CONFLICT`**. The order update is CAS'd on `version` + `codCollectedPaisa` (racer → **409 `COD_COLLECT_RACE`**), and `cod/fail` can never overwrite `PAID`. Evidence: `repository.ts:987-1105`, `routes.ts:1262-1282`, migration `20261024120000_cod_collection_idempotency`. The rider app now reuses one key per (order, amount) and drops it only when the outcome is settled (`useRiderData.ts:298,735-766`, `cod-collect.ts:60`). Tests: `proof-cod.test.ts` (23), journeys J5–J7.

### P1 — blocks the task or breaks a stated requirement

**P1-1 · Selected delivery lost when Android kills the app.**
Selection lived only in memory; a kill mid-shift dropped the rider back to a generic home. **Fixed** — `chooseOrder()` persists the id, boot restores it if the order still exists and is non-terminal (`api.ts:214-226`, `useRiderData.ts:280-290`, `:370-385`).

**P1-2 · English-only auth, verification, and background-tracking copy.**
Hardcoded strings in `AuthGate` and the proof/background cards ignored the EN/HI switch — the exact screens a rider meets first. **Fixed** — ~30 keys added to both dictionaries and wired (`delivery-app/src/i18n.ts`, `screens.tsx` auth + `verify.*` + `bg.*`). Test asserts every EN key has a HI value (`i18n.test.ts`).

**P1-3 · Customer leg navigated to the pickup pin.**
`mapsUrl` was built from the store anchor for every phase. **Fixed** — drop-off legs use `deliveryLat`/`deliveryLng` (falling back to the address string), pickup legs use the store (`screens.tsx:845-860`).

**P1-4 · A new offer was silent for screen-reader users.**
The 30 s countdown is visual only. **Fixed** — `AccessibilityInfo.announceForAccessibility` on offer count increase (`App.tsx:145-157`).

**P1-5 · Pickup handoff. Partially closed (backend).**
"Picked up" is rider self-attestation by default. A server-verifiable handover now exists behind the `pickup_handover_verification` flag (default OFF): store staff issue a short-lived code via `POST /orders/:id/pickup-handover`; the rider submits it on `PICKED_UP`; the server verifies and stamps `Order.pickedUpAt`. The flag is off by default so no order is gated until the store app surfaces the code. See [delivery-integrity-2026-10-24.md](delivery-integrity-2026-10-24.md) §P0-5.

### P2 — friction and reliability edges

**P2-1 · No customer contact path. Open (backend dependency).**
No order read or API route exposes the buyer's phone to the assigned rider (grep across `packages/modules/order`, `packages/api-client`, `apps/delivery-mobile`: zero `buyerPhone`/`customerPhone`). Riders cannot call a customer from the app. Needs a masked relay endpoint (virtual number / in-app call), not raw PII.

**P2-2 · Offline queue is memory-only. Known limit.**
Non-terminal taps queue in memory (`useRiderData.ts:647`); an OS kill loses them. After relaunch the app refetches server truth, so the rider sees the real phase - but must repeat the tap. Persisting the queue was skipped deliberately: removing terminal transitions removed the dangerous replay case. `shortcut:` worth adding if riders report repeated re-taps on flaky networks.

**P2-3 · Profile hides the availability control below the fold.**
On the test device (1080×2400) "Manage availability" is below two cards and off-screen; the e2e flow asserting it failed until a scroll was added. Home carries the same control, so this is navigation friction, not a blocker. Flow fixed (`p0-regression.yaml`).

**P2-4 · Body text is 14 sp, captions 12 sp.**
Pinned in `theme.ts:26-34`. Fine indoors, marginal in direct sun for a rider reading an address. A "high-contrast / large text" toggle would be cheaper than raising the whole scale.

**P2-5 · Every error banner is English-only.**
`errorCopy()` returns hardcoded EN title/safe/next for each code and the banner renders those strings directly (`error-copy.ts:1-60`, `useRiderData.ts` `fail()`), so a Hindi rider sees English exactly when something went wrong. The new `COMPLETION_NEEDS_NETWORK` copy follows the existing shape. Fix is mechanical but touches ~20 codes x 3 strings; deferred rather than half-done.

### P3 — polish

- Several `accessibilityHint`s are still English literals even when the UI is Hindi (e.g. `screens.tsx:621`, `:772`, `:890`). TalkBack reads them in English under HI.
- Bhojpuri button is disabled with an English hint - intentional placeholder (`screens.tsx:1629-1635`).
- Maestro `dev-offer.yaml` cannot run in this dev DB: no `PACKED` order exists, so no offer can be opened. Environment data gap, not a code failure.

### Unknown (not measured, do not claim)

- **Low-end Android frame time / battery.** Glass chrome uses `expo-blur` at intensity 40 (`theme.ts:GLASS`). No profile was run on a low-end device; blur is the usual suspect.
- **Real-world GPS** in urban canyons/tunnels. Only unit-level cadence/guard logic was exercised.
- **Retry storms / rate limits** when many riders reconnect at once.

---

## 3. Changes

| File | Change |
| --- | --- |
| `apps/delivery-app/src/delivery-phase.ts` | `requiresServerConfirm(to)` = terminal ∪ exception |
| `apps/delivery-app/src/cod-collect.ts` | `codRetryOutcome(before, after)` → `LANDED` / `RETRY_SAFE` / `UNKNOWN`; `newCodIdempotencyKey()` |
| `apps/delivery-app/src/error-copy.ts` | `COMPLETION_NEEDS_NETWORK` copy |
| `apps/delivery-app/src/i18n.ts` | EN+HI keys for auth, verification, background tracking, offer announcement |
| `apps/delivery-app/src/index.ts` | exports for the above |
| `apps/delivery-mobile/src/useRiderData.ts` | terminal guard, COD reconcile + per-attempt key, active-order persistence + boot restore, `requestOtp` returns `{ok, devOtp}` |
| `apps/delivery-mobile/src/api.ts` | `loadActiveOrder` / `saveActiveOrder` on secure storage |
| `apps/delivery-mobile/src/screens.tsx` | `DeliveryProofSheet`, footer proof override, localized copy, drop-pin maps |
| `apps/delivery-mobile/App.tsx` | offer screen-reader announcement |
| `apps/delivery-mobile/.maestro/p0-regression.yaml` | scroll to the availability row before asserting it |

No new dependencies. No backend changes *in that change* (the backend P0s were fixed separately — see the integrity audit). Existing module boundaries and design tokens preserved.

---

## 4. Verification (commands run 2026-10-24)

| Check | Result |
| --- | --- |
| `pnpm --filter @faltu/delivery-app test` | **143 passed** (14 files) — re-run 2026-10-24 after the key change |
| `pnpm --filter @faltu/delivery-mobile test` | **27 passed** (5 files) |
| `npx tsc -p tsconfig.json --noEmit` (app) | **clean** |
| `npx expo export --platform android` | **success** — 2.75 MB Hermes bytecode bundle |
| Maestro `smoke.yaml` on `ZA22347M3M` | **pass** (18 commands) |
| Maestro `p0-regression.yaml` | **pass** (23 commands), after the scroll fix |
| Maestro `persistence.yaml` | **pass** — session + tab state survive relaunch |
| Maestro `dev-offer.yaml` | **blocked** — no `PACKED` order in the dev DB, so no offer exists to accept |

Device build: debug APK (`app.faltu.delivery`) against Metro on 8082, backend on `:3000`; sign-in, tabs, earnings, profile, and persistence all rendered from real API data.

Not run: root `pnpm verify` (root `tsc`/`eslint` exclude `apps/*` by repo config; the app was typechecked and bundled directly).

---

## 5. Backend dependencies, in priority order

1. ~~**Require proof to reach `DELIVERED`**~~ — **done**, enforced in `repository.updateOrderStatus` (409 `PROOF_REQUIRED`).
2. ~~**Idempotency key for COD collection**~~ — **done**, durable `CodCollection` ledger + required header.
3. **Masked customer contact** for the assigned rider — new endpoint + relay, never raw phone in the order payload. **Open.**
4. **Store-side pickup verification** (code or scan), shared with the partner app. **Open.**
5. **Photo/signature proof is rider self-attestation** — needs an OTP-only policy for COD/high-value orders or server-side evidence validation. **Open.**

Items 1–2 landed with contract docs, migrations and unit + journey tests — see [delivery-integrity-2026-10-24.md](delivery-integrity-2026-10-24.md) for the evidence and the GO/NO-GO.
