# Checkout consolidation — decision record
**Status:** Partial (consolidation in progress — pending merge approval)

Bases verified: origin/pr/{62..65} merge-bases ALL == origin/master == e0ee2242 (fresh fetch 2026-10-31). Endpoint diffs between these PR siblings are exact sibling deltas.

## Quote implementation: PR 63 (server-authoritative quotes)
Chosen over PR 64 per criteria:
| Criterion | PR63 | PR64 | Winner |
| --- | --- | --- | --- |
| Buyer ownership validation | userId match + non-owner cannot invalidate owner's live quote (comment-guarded del) | userId match → forbidden | 63 (edge-safe delete) |
| Cart/checkout-options fingerprinting | sha256 cart + checkout-options + pricing fingerprints (server-stored) | expectedPricing/expectedCart object compare (server-stored record, compared field-wise) | equal security; 63 cheaper on wire, coarse msg; 64 finer msgs |
| Exact integer-paisa pricing | via order module `quoteOrderPricing` (single source) | same underlying | tie |
| Add-on pricing | add-ons re-resolved from DB at quote AND at checkout reprice | same | tie |
| Inventory revalidation before HARD reserve | prepareCheckout(cart stock map → trim policy → HARD reserve in createOrder) | same stage logic | tie |
| Quote expiry | 120s TTL + Date.parse(expiresAt) recheck | same | tie |
| Idempotent retries / replay | quote deleted on success; NO replay after response loss | quote-use pending/completed marker + checkout IN_FLIGHT guard + replay same-intent | 64 |
| Concurrent cart modification | latestCart re-read immediately before createOrder + CAS clearCartIfUnchanged | expectedCart compare at checkout start only | 63 (TOCTOU-close) |
| Duplicate-order prevention | fingerprint + CAS clear | idem in-flight key + quote-use claim | tie-ish |
| Prevent duplicate orders after crash | no durable claim | no durable claim — DOCUMENTED crash window | neither → consolidation wires `OrderCreationIdempotency` (exists in master schema + repo API, previously unwired) |
| Payment/COD lifecycle | order service COD-confirm path unchanged | same | tie |

Decision: **PR 63's service-level quote architecture as the base**, graft PR 64's quote-use claim + completed-replay record at route level, then wire durable `OrderCreationIdempotency` (key = quoteId, payloadHash = quote's cart+options+intent hash) through cart→order composition (ADR-013: cart module receives dep seams from monolith, order module signs claim/commit/release). Crash-window recovery = replay existing orderId from the durable record; regression test required before we may claim it fixed.

## PR 63 independent carries (kept even if not picked)
- cart store: `CART_STORE_MISMATCH` guard on addItem (prevents silent cross-store wipe).
- `clearCartIfUnchanged` compare-and-delete (Redis Lua CAS wired via server.ts).
- latestCart TOCTOU re-read before order creation.
- rider tip visibility / free-delivery pricing shaping in `toCheckoutQuotePricing` (integers only).

## Payment integrity (62 + 65 composed) — client guards
Combined into apps/buyer-mobile/src/domain/checkout.ts (+ mirrored flow tests):
1. order.id present + server order.totalPaisa = nonnegative safe integer immediately after cart checkout (from 65).
2. payment.amountPaisa = nonnegative safe integer AND equal to order.totalPaisa BEFORE opening Razorpay or confirming mock (62 + 65 style, strict Number.isSafeInteger).
3. runBuy gets the same cross-check before confirmPayment (from 6662; 65 missed runBuy).
4. COD flow: no PSP interaction (verify branch).
No fallback to client-computed totals anywhere.

## CI failures phase (resolved 2026-10-31)
GitHub runs 41053102511 (62), 41067693790 (63), 41058417399 (64), 41068406087 (65): all fail at
`gate (24)` with integration/docker skipped. Job logs are expired upstream
(`BlobNotFound`, gh api → 404) — reproduced locally instead:

| PR | Local `pnpm verify` | Root cause |
| --- | --- | --- |
| 62 | pass | none locally; CI-only (logs unretrievable) |
| 63 | **fail** | `cart/src/validators.ts` — PR63 added REQUIRED `quoteId` to `checkoutBodySchema` but kept master's `.refine(...).default({})`; zod v4 rejects `{}` as default for a required field → TS2769 in `tsc -b`. Consolidation drops the leftover `.default({})` (quote-first contract) — fixed here. |
| 64 | **fail** | `buyer-mobile src/state/CartProvider.tsx` passes `tipPaisa`/`promoCode` in `CheckoutOptions`; 64's rewritten `checkout.ts` dropped both fields → TS2339 ×2. Consolidation keeps the PR63 fields — fixed here. |
| 65 | pass | none locally; CI-only (logs unretrievable) |

62/65 both verify clean locally on identical code ⇒ their CI-only failures are
not reproducible properties of the four-PR content (logs lost); not rerun
blindly (per task rules). The two evidenced root causes (63, 64) are exactly
the divergences the consolidation repairs.

## Integration run classification (2026-10-31, consol-int3)

Suites that fail identically on master-based PR trees (t5-45/50/52/60/62/64/65/66
logs) are **pre-existing master breakage**, not consolidation regressions:

| Failure class | Evidence | Cause |
| --- | --- | --- |
| `refund-order-outbox-worker.integration` FK `OrderEvent_orderId_fkey` (4 tests) | identical FAIL lines in t5-45/56/60/64/65 | test teardown deletes `Order` before its `OrderEvent` children — ordering bug in the pre-existing test, not touched by 62–65 |
| `db-deploy.integration` parity trio (3 tests) | identical in all eight t5 logs | shared disposable-cluster/migration-journal drift, infra-level, unrelated to checkout |

`server.integration` "rejects a malformed body before auth" (401/500 vs 400)
was **master test drift**, solved by two ports (test-only + one middleware
branch): master's expectation `body:{}` → 400 contradicts its own sibling test
(missing secret → 401) under the deliberate auth-first webhook route; PR-era
trees rewrote it (`{not json` → genuine `entity.parse.failed` → 400) with an
explicit `401` for `{}` and added the `entity.parse.failed → 400` branch to
the monolith error middleware. Both ported verbatim from the PR66 tree; suite
now 23/23 in isolation.

## Work order
1. apply pr63 wholesale onto consol (git apply of full pr vs master diff).
2. graft 64 replay markers into cart/checkout route; wire durable claim seams in server.ts + cart deps.
3. compose 62+65 payment guards + tests.
4. runs: pnpm install → typecheck affected + verify + integration + contract checks.
