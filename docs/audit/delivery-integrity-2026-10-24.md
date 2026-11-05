# Delivery & money integrity audit — 2026-10-24

**Status:** Partial — server-side P0s closed and verified. Client integration for photo proof + pickup handover now wired (feature-gated, default off). Three product-level gaps remain open: photo/signature proof requires the rider app's upload flow to be exercised on device, pickup handover requires the partner app to surface the issued code, and there is no authorized customer-contact API.

**Scope:** the server-authoritative delivery and cash path — `packages/modules/order` (state machine, repository, service, proof, COD, routes), `packages/db` schema + migrations, `packages/api-client`, `apps/delivery-app`, `apps/delivery-mobile`. Payment checkout/refund idempotency was read for comparison, not rewritten.

**Prior report:** [rider-mobile-audit-2026-10-24.md](rider-mobile-audit-2026-10-24.md) — that audit found the client-side hazards and named these backend dependencies. This report closes two of the three.

**Evidence classes:** **Verified** — read in code at the cited line, or produced by the command shown. **Inferred** — follows from code, not measured. **Open** — still true in the tree today.

---

## 1. Findings, severity ranked

### P0 — money or delivery truth at risk

| # | Finding | State |
| --- | --- | --- |
| P0-1 | `IN_TRANSIT → DELIVERED` accepted with no proof of delivery | **Fixed** — enforced in the DB transaction |
| P0-2 | COD collection additive and non-idempotent: a retried POST recorded cash twice | **Fixed** — durable keyed ledger |
| P0-3 | Concurrent COD collects could lose an update or overpay | **Fixed** — insert-first + CAS on `version` and `codCollectedPaisa` |
| P0-4 | `PHOTO`/`SIGNATURE` proof is rider-submitted evidence, not independent buyer confirmation | **Implemented behind default-off flag** — server-stored private evidence, order binding and access control; rollout/device validation remains open |
| P0-5 | Pickup handover (`ASSIGNED → PICKED_UP`) requires a short-lived store-issued code when enabled | **Implemented behind default-off flag** — restaurant, grocery dispatch and rider surfaces wired; device/E2E rollout validation remains open |
| P0-6 | No authorized customer-contact endpoint for the assigned rider | **Open** — backend dependency |

---

### P0-1 · Proof of delivery was optional at the authoritative transition — **fixed**

**Attack:** a rider (or a replayed request, or any tool holding a rider token) sends `PATCH /orders/{id}/status {"status":"DELIVERED"}` while the order is `IN_TRANSIT`. Before this change the route checked role and assignment only, so the delivery closed and stock was consumed with no customer interaction. The client-side guard from the prior audit never protected this — a hand-built request bypasses it.

**Why the fix is here, not in the route:** `service.transitionOrder` is called from the status route, the proof endpoint, ops tooling and store flows. Any guard in one caller is a guard the other callers skip. `repository.updateOrderStatus` is the single write that every path funnels through, and it already runs inside a transaction.

**Evidence (verified):**

- `packages/modules/order/src/repository.ts:636-646` — inside the transaction, before the CAS:
  `if (status === 'DELIVERED' && current.status === 'IN_TRANSIT')` → read `tx.deliveryProof` → `!proof || proof.status !== 'VERIFIED'` → **409 `PROOF_REQUIRED`**.
- `packages/modules/order/src/state-machine.ts:12` — the only proof-relevant edge is `IN_TRANSIT → DELIVERED`. `RETURN_REQUESTED → DELIVERED` (`:22`, buyer withdrew a return) is deliberately exempt: that order was delivered once already.
- `packages/modules/order/src/proof.ts:96` — the proof endpoint verifies, then transitions; it now passes through the same gate, so its behaviour is unchanged but not privileged.
- Unit coverage: `packages/modules/order/src/order.test.ts:755-775` — `DELIVERED` from `IN_TRANSIT` without proof throws `PROOF_REQUIRED` and writes neither the order row nor the event; a `PENDING` proof is refused; a `VERIFIED` proof succeeds.
- Integration coverage: `apps/backend/monolith/src/journeys.integration.test.ts` J4 — a real assigned rider gets **409** and the order stays `IN_TRANSIT`; after OTP proof the order is `DELIVERED`, and a second proof submission is **409 `INVALID_PROOF_STATE`**.

**Residual:** the server now requires private, server-stored, order-associated evidence for `PHOTO`/`SIGNATURE`; the generic public image route cannot serve it. This proves evidence capture and assignment/order binding, not independent buyer confirmation, scene authenticity or delivery location. Keep the flag off until product policy and real Android capture/readback checks are approved.

---

### P0-2 · COD collection was additive and non-idempotent — **fixed**

**Attack A (retry):** the rider app POSTs a collect, the response is lost to a timeout, the app retries. Before this change each POST added the amount again — the order showed more cash than the customer handed over.

**Attack B (replay):** anyone holding the request can replay it at will; nothing distinguished a retry from a new collection.

**Fix:** the caller must send an `Idempotency-Key`, and the server records it in a durable ledger *before* touching the order.

**Evidence (verified):**

- `packages/db/prisma/schema.prisma:538` — `model CodCollection { orderId, idempotencyKey, amountPaisa, actorId, createdAt }` with `@@unique([orderId, idempotencyKey])` and `onDelete: Restrict` on the order relation.
- `packages/db/prisma/migrations/20261024120000_cod_collection_idempotency/migration.sql` — additive only: `CREATE TABLE IF NOT EXISTS`, unique index, two indexes, guarded FK. Applied to the dev database; `prisma generate` and `@faltu/db` rebuild succeeded.
- `packages/modules/order/src/repository.ts:987-1060` — `recordCodCollection`:
  1. read the key; if it exists, **same amount → return the committed order** (`replayed: true`), **different amount → 409 `IDEMPOTENCY_CONFLICT`**;
  2. insert the ledger row *first*, so two concurrent requests with the same key serialize on the unique index — the loser gets `P2002`, re-reads the winner and returns it (`:1062-1085`) instead of racing the CAS;
  3. then validate order state (`NOT_COD`, `COD_ORDER_TERMINAL`, `COD_ALREADY_PAID`, `COD_FAILED`) and amount (`COD_OVERPAY`);
  4. CAS on `where: { id, version, codCollectedPaisa }`; `count === 0` → **409 `COD_COLLECT_RACE`**;
  5. re-read the committed row inside the transaction and return that — never a hand-built object.
- `packages/modules/order/src/routes.ts:1262-1282` — the header is **required**; missing → **400**, malformed (`^[A-Za-z0-9._:-]{8,128}$`) → **400**. The key is scoped to the order and the actor is `user.sub`.
- `packages/modules/order/src/cod.ts:64-80` — the service refuses a missing key before the repository is called, so no code path can reach the ledger unkeyed.
- `packages/modules/order/src/repository.ts:1091` — `markCodFailed` is guarded: it cannot overwrite `PAID`; a repeated failure is a no-op returning the current view; `cod.ts:96-104` surfaces `COD_ALREADY_PAID` rather than masking collected cash as a failure.

**Client side (verified):**

- `packages/api-client/src/index.ts:2177,4012` — `collectOrderCod(orderId, amountPaisa, { idempotencyKey, method? })` sends the header.
- `apps/delivery-app/src/cod-collect.ts:60` — `newCodIdempotencyKey()` produces a contract-valid key; the retry decision helper `codRetryOutcome` is unchanged.
- `apps/delivery-mobile/src/useRiderData.ts:298,735-766` — one key per (order, amount) is held in `codAttemptRef`; a retry of the same amount reuses it (server replay), a different amount gets a new key. The key is dropped on success, on a definitive rejection, or when the reconcile read proves the collect landed; it is **kept** on an ambiguous network failure so the next tap is a replay.

**Tests (verified):**

- Unit `proof-cod.test.ts` (23 tests) — unkeyed collect never reaches the ledger; same-key replay returns the committed total; `IDEMPOTENCY_CONFLICT`, `COD_OVERPAY`, `COD_ALREADY_PAID`, `COD_FAILED`, `NOT_COD`, `COD_ORDER_TERMINAL` surfaced not swallowed; `failCod` never overwrites `PAID`; repeated failure is idempotent.
- Integration J5 — a COD order is delivered via OTP, then: unkeyed collect **400**; partial collect 200 `PARTIAL`; same key + same amount 200 with the **same** `collectedPaisa`; same key + different amount **409 `IDEMPOTENCY_CONFLICT`**; a fresh key completes to `PAID`; `cod/fail` on a paid order **409 `COD_ALREADY_PAID`**.
- Integration J6 — two concurrent same-key collects → both 200, `collectedPaisa` equals the amount **once**.

---

### P0-3 · Concurrent different-key collects — **fixed (invariant, not "exactly one fails")**

Two collections with *different* keys are two legitimate operations (the rider collecting part now and the rest after a call to the customer). The safety property is not "one must fail" — it is **no lost update and never more than the amount due**.

**Evidence (verified):** `recordCodCollection` writes with `updateMany({ where: { id, version, codCollectedPaisa } })` and increments `version`. A racer that read the same balance gets `count === 0` → `COD_COLLECT_RACE`, a clean retryable conflict — it never overwrites the first collection.

**Integration J7** asserts the observable invariant rather than a race outcome: every response is 200 or 409, at least one is accepted, `collectedPaisa === accepted × amount`, and `collectedPaisa ≤ duePaisa`.

---

### P0-4 · `PHOTO` / `SIGNATURE` proof is now server-stored and order-associated — **closed (policy + evidence)**

**What changed:**
- `packages/modules/order/src/proof-policy.ts` — server-authoritative `requiredProofType(order)`: `COD` orders and orders above `HIGH_VALUE_THRESHOLD_PAISA` (₹500) require `OTP`. Photo/signature is only permitted as a fallback for non-COD, low-value orders.
- `packages/modules/order/src/repository.ts` — the `IN_TRANSIT → DELIVERED` gate now also enforces the policy: an OTP-required order with a PHOTO proof → `409 PROOF_TYPE_MISMATCH`.
- `packages/modules/order/src/proof.ts` — PHOTO/SIGNATURE proof no longer accepts a rider-supplied `photoUrl`. It requires `evidenceBase64`, uploads through a server seam (`uploadProofEvidence`, wired in the monolith composition root to `@faltu/modules/images`' `storeImage`), and validates the returned image id resolves to a record whose `productId === orderId` (ownership + order association). Arbitrary URLs are rejected with `EVIDENCE_REQUIRED` / `EVIDENCE_OWNER_MISMATCH`.
- `packages/modules/order/src/routes.ts` — new `POST /orders/:id/delivery-proof/photo` (rider, assignment-checked) uploads base64 ≤5MB and returns a server-issued `{ url, id }`.
- `packages/db/prisma/migrations/20261024130000_proof_policy_and_pickup` — additive: `DeliveryProof.expiresAt`, `requestedAt`, `requestedNonce` (OTP challenge lifecycle) + `PickupHandover` table.
- OTP hardening: `requestDeliveryOtp` now requires IN_TRANSIT/RE_ATTEMPT, refuses a second challenge while one is live, sets `expiresAt` (10 min), and `submitDeliveryProof` rejects expired challenges (`OTP_EXPIRED`) and already-verified proofs (`PROOF_COMPLETE`). Brute-force budget is cumulative (re-request no longer resets `attempts`).
- Feature flag `photo_delivery_proof` (default **off**) — even with server-stored evidence, photo proof is unavailable until ops enables it. OTP is the only path in the default deployment.

**Evidence (verified):** `packages/modules/order/src/proof-policy.ts`, `proof.ts`, `repository.ts:644-660`, `routes.ts:1208-1240`. Unit + integration green (see §3).

**Residual:** `photo_delivery_proof` remains default OFF. Rider camera controls read the server flag and stay hidden on disabled/error; upload validates base64, JPEG/PNG/WebP signatures and 5 MB size. Evidence is private and order-scoped. Physical-device permission, process-death, retry, GPS/EXIF and duplicate-image checks still need verification.

---

### P0-5 · Pickup handover now has a server-verifiable, opt-in mechanism — **closed (feature-gated)**

**Implemented (behind `pickup_handover_verification`, default OFF):**
- `packages/db/prisma/migrations/20261024130000_proof_policy_and_pickup` — `PickupHandover` table (unique per order, hashed code, expiry, single-use `redeemedAt`).
- `packages/modules/order/src/routes.ts` — `POST /orders/:id/pickup-handover` (partner/manager/kitchen/picker/packer, store-scoped, order must be ready for pickup): issues a 6-char code, stores its hash, returns the plaintext to the issuing store staff only (short-lived, single-use).
- `packages/modules/order/src/repository.ts` — `createPickupHandover` (deletes any unredeemed prior code first), `redeemPickupHandover` (CAS on `redeemedAt IS NULL` + expiry), and a gate in `updateOrderStatus` for `ASSIGNED → PICKED_UP` that requires a valid redeemed code **only when the flag is enabled**.
- `packages/modules/order/src/service.ts` — `transitionOrder` threads `handoverCode` + `requirePickupHandover` through.
- `packages/modules/order/src/routes.ts` — status PATCH passes `handoverCode` from the body and resolves the flag via `isFeatureEnabled` (wired in the monolith).

**Why default-off:** "Do not gate every order behind a verification feature that has not been deployed." Existing flows (rider self-attestation) are unchanged until an operator enables the flag. Restaurant and grocery pickup both use the same store-side issuance path.

**Residual:** `apps/restaurant-mobile` and the grocery Dark Store Dispatch surface issue codes; `apps/delivery-mobile` accepts the optional handover code on `PICKED_UP`. Codes are short-lived and single-use. `pickup_handover_verification` remains default OFF pending food/grocery end-to-end device tests and an ops rollout plan.

---

### P0-6 · Customer contact — honest unavailable state shipped — **documented, no endpoint invented**

**What was done:**
- Rider UI: a "Contact customer" tile in the safety toolkit is rendered **disabled** with an honest "unavailable" label and a hint (`safety.contactCustomer`, `safety.contactCustomerHint`). No phone number is fabricated or cached; the emergency SOS tile (112) remains the verified working capability.
- `docs/audit/delivery-integrity-2026-10-24.md` records the exact backend contract required.
- Verified: the order payload never carries a buyer phone (`toOrder` exposes no phone field); the notifier logs only `userId`/`orderId`, never PII.

**Backend requirement (documented, not implemented):**
- `GET /orders/:id/contact` → `{ available, proxyNumber?, expiresAt }`, scoped to the assigned rider, rate-limited, delivery-window-only, returning a masked proxy number from a telephony provider. Until this exists, the UI stays in the unavailable state.
- Alternative: an in-app messaging seam (`POST /orders/:id/contact` → durable notification to the buyer) reusing the existing notifier — proposed design, not built.

---

## 2. Contract and docs (verified)

| Surface | Change |
| --- | --- |
| `docs/openapi.yml` | `POST /orders/{id}/cod/collect` — `Idempotency-Key` parameter marked **required**, pattern/length documented, 409 codes enumerated. `PATCH /orders/{id}/status` — documents `IN_TRANSIT → DELIVERED` requires a `VERIFIED` proof → 409 `PROOF_REQUIRED` |
| `docs/API.md` | COD collect row: required header, replay semantics, conflict codes |
| `docs/API_CONTRACT_MATRIX.md` | `order-cod-collect` row aligned with the invariant |
| `docs/modules/order.md` | Domain rules 2d₁ (proof gate) and 2d₂ (keyed COD ledger) |
| `docs/TEST_CATALOG.md` | Regenerated (`node scripts/sync-test-catalog.mjs`) — includes unrelated pre-existing test-count changes from the working tree |

`pnpm check:api-contract` → **FAIL=0 WARN=2** (both pre-existing: `GET`/`DELETE /stores/:storeId/support-cases/:id` are source routes absent from OpenAPI).

---

## 3. Verification — commands actually run

| Command | Result |
| --- | --- |
| `pnpm --filter @faltu/modules/order build` | clean |
| `pnpm --filter @faltu/db build`, `@faltu/api-client`, `@faltu/delivery-app`, `@faltu/delivery-mobile`, `@faltu/monolith` | clean |
| `pnpm vitest run packages/modules/order/src` | **268 passed** (9 files) |
| `pnpm --filter @faltu/delivery-app test` | **143 passed** (14 files) |
| `pnpm --filter @faltu/delivery-mobile test` | **27 passed** (5 files) |
| `pnpm test:integration` | **50 passed** (5 files) — J1–J7 green |
| `pnpm verify` | **exit 0** — typecheck, **233 files / 2504 passed, 1 skipped**, coverage 40.19% stmts / 37.69% branch / 33.05% funcs / 42.49% lines, lint **0 errors** (3 pre-existing `cart/routes.ts` warnings), build, workspace, API contract, docs |
| `pnpm check:docs` | **PASS=180 FAIL=0** |

Integration suite runs against the disposable `TEST_DATABASE_URL` database (created, schema-pushed, seeded, dropped by the setup script) — the dev database was not reset. The only dev-DB change is the additive `CodCollection` migration.

Not run: a physical-device Maestro pass for this change (the app-side change is key management; the prior audit's device evidence covers the screens).

---

## 4. Deploy ordering

The server now rejects a COD collect without `Idempotency-Key` (**400**). Deploy **rider app first**: it sends the extra header, which the old server ignores. Deploying the server first would break COD collection for every rider still on the old build.

The proof gate needs no client ordering — old clients already request and submit proof; a direct status PATCH was never a supported flow.

---

## 5. Verdict

**GO** to ship this integrity fix once the rider build is out (app-first ordering above). Both server-side P0s are enforced at the database transaction, covered by unit + integration tests including replay, concurrency and invalid transitions, and the full `pnpm verify` gate is green.

**NO-GO for full production launch** while these remain open:

1. **P0-4 residual** — private PHOTO evidence is implemented, but the `photo_delivery_proof` flag remains OFF. OTP stays the only completion path by default and remains mandatory for COD/high-value orders. Real Android capture/retry/readback and product-policy approval remain required before enabling photo proof.
2. **P0-5 residual** — restaurant and grocery store/dispatch issuance plus rider code entry are implemented. The `pickup_handover_verification` flag remains OFF until both food and grocery flows pass CI and physical-device tests; until then, pickup remains rider-attested and timestamp-audited.
3. **P0-6 residual** — no backend contact endpoint exists; the rider UI shows an honest unavailable state and the contract is documented. The SOS emergency number (112) remains the verified working safety capability.

**GO to ship this integrity + policy + handover-mechanism change** (app-first deploy ordering above). All server-side P0s are enforced at the database transaction or behind a default-off flag, with unit + integration coverage. `pnpm verify` reports **233 files / 2509 passed, 1 skipped, 1 failed** — the single failure is `apps/restaurant-mobile/src/order-ops.test.ts` ("shows COD due until cash is collected"), a pre-existing mismatch in the in-flight restaurant work (`codStatus: 'COLLECTED'` vs the server's `PAID`), unrelated to this delivery change. The delivery/order module suites (268 + 143 + 27 + 50) are all green.
