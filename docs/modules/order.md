# Order Module

**Last Updated:** 2026-12-30
**Status:** Implemented
**Package:** `@faltu/modules/order` · **Path:** `packages/modules/order`
**Mount:** `/orders` on `@faltu/monolith`
**HTTP SSOT:** [../API.md](../API.md) · **State graph:** [../ORDER_STATE_MACHINE.md](../ORDER_STATE_MACHINE.md)

---

## Fit in Stage 1

Owns the **buyer order** as the commercial spine of Faltu’s 10‑minute delivery flow. Payment and dispatch hang off this record. Stock HARD-reserve is **injected** at the monolith composition root (`reserveLines` from inventory) — order never depends on `@faltu/modules/inventory`. Mounted by:

```ts
// apps/backend/monolith/src/server.ts
app.use('/orders', createOrderRoutes({ reserveLines, releaseLines, consumeLines, isFeatureEnabled }));
```

## Responsibilities

| Does | Does not |
| --- | --- |
| Create order + line items; price from `Product.pricePaisa` | Own inventory tables (injected `reserveLines`) |
| List/get with owner-or-admin rules | Charge money (see payment module) |
| Transition status via pure state machine | Emit Redpanda events |
| Append `OrderEvent` on each status write | Role-gated ops transitions (picker/rider) |

## Code map

```text
packages/modules/order/src/
  routes.ts          Express + auth + Zod
  access.ts          canAccessOrder(user, order)
  service.ts         create / get / list / transition
  repository.ts      Prisma Order, OrderItem, OrderEvent, Product
  state-machine.ts   TRANSITIONS map (pure)
  validators.ts      createOrderSchema, updateStatusSchema, rateOrderSchema
  rating.ts          Stage 17 Redis/memory order ratings
  report.ts          Owner's Hub aggregates (pure: sales/orders/cancelled, by hour)
  types.ts           Order, OrderItem, CreateOrderInput
  index.ts           orderRoutes, types
```

## Public exports

```typescript
export { orderRoutes } from './routes.js';
export type { Order, CreateOrderInput } from './types.js';
```

## HTTP surface

| Method | Path | AuthZ | Success |
| --- | --- | --- | --- |
| `POST` | `/orders` | Any JWT; `buyerId` forced from `sub` | `201` Order (`CREATED`); optional `deviceId`/`deliveryAddress` fingerprints feed fraud velocity rules (FRAUD_DETECTION.md) |
| `GET` | `/orders` | Buyer → own; admin/support → role-limited legacy list; partner/manager/picker/packer/kitchen → authorized store(s). Legacy `?limit=`/`?offset=` remains. Store queues may use `?pagination=cursor&limit=200&cursor=<last-order-id>` (cursor omitted for first page). | Legacy `200` Order[] or cursor `200` `{ items: Order[], nextCursor: string | null, hasMore: boolean }` |
| `GET` | `/orders/:id` | Owner or admin | `200` / `404` |
| `GET` | `/orders/:id/timeline` | Same ACL | Stages 12–13 + 17 + 33 + 37 + 51: status, events, actions, ETA/phase, rating flags |
| `PATCH` | `/orders/:id/rating` | Buyer owner | Stage 51: edit existing rating |
| `DELETE` | `/orders/:id/rating` | Buyer owner | Stage 37: delete rating (re-rate allowed) |
| `PATCH` | `/orders/:id/note` | Buyer owner | Stage 33/38: edit note + optional structured `code` |
| `POST` | `/orders/:id/tip` | Buyer owner | Stage 40: post-delivery tip add-on (Redis; no PSP) |
| `POST` | `/orders/:id/rating` | Buyer owner · post-delivery · once | `201` OrderRating (Redis) |
| `GET` | `/orders/:id/rating` | Same ACL | `200` / `404` |
| `PATCH` | `/orders/:id/status` | Owner or admin; buyers only `CANCELLED` / `RETURN_REQUESTED`; body `{ status }` | `200` / `403` / `404` |
| `POST` | `/orders/:id/return` | Buyer owner · DELIVERED · 24h | `200` RETURN_REQUESTED + window meta |
| `POST` | `/orders/:id/return/complete` | Ops · RETURN_REQUESTED | `200` RETURNED + restock + optional `refund` |
| `POST` | `/orders/:id/cancel` | Buyer/ops when CANCELLED allowed; Support requires `caseId` for confirmed payments | `200` CANCELLED/REFUNDED/SETTLED + optional `refund`; Support case must be exact-order, refund-intent, OPEN/RESOLVED |
| `POST` | `/orders/:id/settle` | admin/support/manager | `200` SETTLED |
| `GET` | `/orders` | Admin omit `buyerId` → all (cap 200) | `200` |

Full bodies and examples: [API.md § orders](../API.md). Seed UUIDs: [ONBOARDING.md](../ONBOARDING.md).

## Domain rules

Order pricing requires `Product.listed` at the submitted store. For restaurant orders, the insert transaction checks the distinct dish IDs under shared row locks in product ID order. A withdrawal between pricing and insertion rejects the order. Grocery checkout uses the [inventory reservation journal](inventory.md) before insertion. A committed reservation can survive an interrupted insert, so recover with the original intent while its quote is valid.

1. **Paisa only** — `totalPaisa`, `unitPricePaisa` are integers.
2. **Create:** ≥1 line item; UUIDs for storeId/productId; prices looked up server-side.
2b. **Stock.** Keyed grocery checkout calls `reserveCheckoutLines`. The unkeyed path uses `reserveLines`. Insufficient stock returns **409** `INSUFFICIENT_STOCK`. A dish withdrawn during insertion returns **409** `PRODUCT_NOT_AVAILABLE`.
2b′. **Create failure after reserve.** Keyed creation retains the logged reservation for a retry through the same claim. Unkeyed failures attempt to release reserved stock. Investigate unlinked HARD units through [inventory reconciliation](inventory.md).
2b″. **Picker substitution:** `POST /:id/substitute` names a source product ID, not an individual order-line ID. The repository mutation updates every commercial `OrderItem` line for that source SKU, so replacement reservation, original release, rollback and reported price delta aggregate all matching line quantities. The stock effect uses one source-SKU operation identity; multiple replacement targets for one source SKU are ambiguous and fail closed during recovery.
2b‴. **Post-checkout add-items saga:** `POST /:id/items` requires an 8–128 character `Idempotency-Key`. The durable mutation record is scoped to buyer + order + key and stores the canonical payload hash, server-priced lines, stock operation base key, target total and saga state. A per-order PostgreSQL lease serializes distinct requests. The order is re-read after lease acquisition so a mutation is never prepared from a stale pre-lease order snapshot; a pre-stock mismatch conditionally fails only a still-`PREPARED` intent. Reusing a key with a different payload returns `409 IDEMPOTENCY_KEY_CONFLICT`; same-key retries resume PREPARED → STOCK_RESERVED → PAYMENT_UPDATED → COMPLETED, while a distinct key permits an intentional second add with identical lines. Product and active add-on prices are resolved from server catalog records; client-supplied customization `pricePaisa` is ignored. Reserve and rollback use deterministic StockOperation keys. Transient or ambiguous inventory reserve failures leave the add-items intent `PREPARED` for same-key replay; only a deterministic out-of-stock result makes the reservation phase terminal (later payment rejection can also terminalize the intent after safe compensation). Ambiguous payment outcomes keep the saga recoverable and block order status transitions; the real-PSP capture-increase rejection or a confirmed-payment decrease rejection instead triggers idempotent stock compensation. Payment amounts never decrease via add-items sync; mock-only increases use a conditional database update that cannot overwrite a refunded payment or a newer amount. For COD, `codDuePaisa` increases atomically with `totalPaisa`, `codCollectedPaisa` is preserved, and collection status is recalculated unless already flagged for reconciliation. The same order-row lock and `version` increment fence concurrent COD collection CAS updates. The intent, final order total and COD due are bounded to PostgreSQL Int32 (≤2,147,483,647 paisa); an unrepresentable add returns `409 ADD_ITEMS_TOTAL_OUT_OF_RANGE` before stock or payment side effects or creation of the durable add-items intent. Keep `add_items_after_checkout` disabled until the focused unit, fault-injection and real PostgreSQL/Redis verification gates pass.
2c. **Cancel (when wired):** `CANCELLED` → `releaseLines` HARD→AVAILABLE; fail → **409** `STOCK_RELEASE_FAILED`.
2c′. **Returned (when wired):** `RETURNED` → `releaseLines` HARD→AVAILABLE (reverse logistics); `FAILED_DELIVERY` keeps HARD until re-attempt or return.
2d. **Delivered (when wired):** `DELIVERED` → `consumeLines` HARD→CONSUMED; fail → **409** `STOCK_CONSUME_FAILED`.
2d₁. **Proof gate (P0, server-authoritative):** `IN_TRANSIT → DELIVERED` is accepted only when the order's `DeliveryProof.status = VERIFIED`. The check lives inside `repository.updateOrderStatus`'s transaction, so `PATCH /:id/status`, the proof endpoint, and ops tooling all hit it; a proof-less attempt is **409** `PROOF_REQUIRED`. `RETURN_REQUESTED → DELIVERED` (buyer withdrew a return) is exempt — that order was delivered once already. Photo/signature proof is rider-attested (no buyer challenge), see the 2026-10-24 integrity audit.
2d₂. **COD collection (P0, idempotent + tender-audited):** `POST /:id/cod/collect` requires an `Idempotency-Key` header scoped to the order. The durable `CodCollection` row records rider-reported `CASH`/`UPI` (legacy rows remain `NULL`/unknown; omitted method defaults to CASH for older clients). A replay must match amount and any previously captured tender or returns **409** `IDEMPOTENCY_CONFLICT`. `GET /:id/cod/collections/:key` returns the exact committed receipt so a mobile client can recover an ambiguous timeout or app restart without guessing from aggregate totals. The order update is CAS'd on `version` + `codCollectedPaisa`; PAID/FAILED/terminal states and overpay are refused. UPI is rider-reported, not PSP-verified. `POST /:id/cod/fail` can never overwrite PAID.
2d′. **Post-delivery return (Stage 6):** `DELIVERED` → `RETURN_REQUESTED` (buyer, 24h); complete → `RETURNED` + `restockLines` AVAILABLE. RTO `RETURNED` still `releaseLines` HARD.
2d″. **Auto-refund return (Stage 9):** complete post-delivery return → ledger `markRefunded` when flag `auto_refund_on_return` on; response includes `refund` meta.
2d‴. **Auto-refund cancel (Stage 10):** `POST /orders/:id/cancel` → release stock + `markRefunded` when flag `auto_refund_on_cancel` on; Support cancellations of confirmed payments require a linked refund-intent case in OPEN/RESOLVED state, exact to the payment order, checked before cancellation and again before the refund. Support cannot cancel through generic status PATCH.
2d⁗. **Auto-settle (Stage 11):** after ledger refund, flag `auto_settle_on_refund` advances `RETURNED`/`REFUNDED` → `SETTLEMENT_PENDING` → `SETTLED`. Manual: `POST /orders/:id/settle`.
2d⁙. **Rating (Stage 17):** buyer may `POST /orders/:id/rating` once after delivery (Redis `faltu:order:rating:{id}`); timeline exposes `rating` + `actions.canRate`.
2d₅b. **Edit rating (Stage 51):** `PATCH /orders/:id/rating` updates stars/comment; `canEditRating`; re-folds store aggregate.
2d₆. **Store aggregate (Stage 18):** each successful rate bumps Redis `faltu:store:rating:{storeId}`; catalog embeds on `GET /stores`.
2d₇. **Delivery note (Stage 20/38):** optional `deliveryNote` + `deliveryNoteCode` → Redis JSON meta; timeline display + code.
2d₇b. **Edit note (Stage 33/38):** `PATCH /orders/:id/note` while CREATED…PACKED; optional `code`; empty clears; `actions.canEditNote`.
2d₈. **Cancel reason (Stage 29–31):** optional `{ reason?, code? }` on cancel → Redis JSON; timeline `cancelReason` + `cancelCode`.
2d₉. **Return reason (Stage 32):** optional `{ reason?, code? }` on return → Redis JSON; timeline `returnReason` + `returnCode`.
2e. **Payment confirm (monolith):** `advanceToPaymentConfirmed` steps CREATED→PENDING_PAYMENT→PAYMENT_CONFIRMED. On a dark store it then auto-accepts to STORE_ACCEPTED (actor `system:auto-accept`) and writes the picklist — Mode Q has no human accept step. `kitchenFloorBlocked` in `access.ts` blocks partner/kitchen roles from driving STORE_ACCEPTED/PICKING/PACKING/PACKED on a dark store (they can still cancel).
2f. **Merchant reject (ETERNAL_SPLIT Mode F):** `merchantRejectOrder` refuses a live order from `PAYMENT_CONFIRMED`/`STORE_ACCEPTED` and lands on `CANCELLED` (no new status). `IOOS` additionally sets `Product.listed = false` through the injected `markProductsUnlisted` seam — one update scoped by `storeId`, so a bad caller cannot unlist another store's SKUs. Refused on a stocked store (`IOOS_NOT_MENU_STORE`): a dark-store out-of-stock is the picker substitution flow.
2g. **Merchant-agreed cancel (ETERNAL_SPLIT Mode F):** on a menu store a *buyer* cancel from `STORE_ACCEPTED`…`PACKED` parks in Redis `faltu:order:mac:{orderId}` (`requestMerchantCancel`) instead of cancelling; the kitchen answers with `decideMerchantCancel` → `confirm` (real cancel + refund hook) or `deny` (order untouched, event note). No order status, no table.
2h. **Kitchen prep minutes:** optional `prepMinutes` (1–180) on the `PATCH /:id/status` body, written only when `status === 'STORE_ACCEPTED'` and `repMinutes` is still unset. Display only.
2i. **Acceptance SLA:** `expireUnacceptedOrders` cancels orders still at `PAYMENT_CONFIRMED` after `ACCEPT_TIMEOUT_MS` (90 s) via the ordinary `CANCELLED` transition; driven by a 15 s timer at the composition root, never on a request path.
3. **Missing product / wrong store** → **400** `BAD_REQUEST` (`Product not found in store: …`).
4. **Transitions** only if `canTransition(from, to)` in `state-machine.ts`.
5. **Illegal transition / missing / wrong owner** → service `null` → HTTP **404** `NOT_FOUND` (not 409).
6. **Audit:** every successful status change inserts `OrderEvent` `{ fromStatus, toStatus, actorId }` in the same transaction as the status update.
7. **Same-status recovery:** a retry returns the committed order without appending another `OrderEvent`, while `reconcileCommittedStockEffects` replays the original idempotent terminal stock operation keys and, for persisted substituted lines, the replacement-reserve and original-release keys. A recovery failure is surfaced; this does not replace full open-order inventory reconciliation or repair payment/order mutation corruption.

Primary edges for a happy path:

`CREATED` → `PENDING_PAYMENT` → `PAYMENT_CONFIRMED` → … → `DELIVERED`
(Full table in ORDER_STATE_MACHINE / `state-machine.ts`.)

## Data (Prisma)

| Model | Role |
| --- | --- |
| `Order` | buyerId, storeId, status, totalPaisa |
| `OrderItem` | productId, quantity, unitPricePaisa |
| `OrderEvent` | append-only transition log |
| `Product` | read `pricePaisa` on create |

Schema owner: [@faltu/db](./db.md).

## Cross-module behavior

| Interaction | Stage 1 reality |
| --- | --- |
| Payment | Independent. Confirming payment **does not** call this module. Client should PATCH status toward `PAYMENT_CONFIRMED`. |
| Inventory | Independent package. Monolith injects `reserveLines` / `releaseLines` / `consumeLines` at route mount. |
| WS gateway | No direct publish from this package. |

## AuthN / AuthZ

- All routes: `requireAuth` ([utils](./utils.md)).
- Get + status: `canAccessOrder` → `role === 'admin' \|\| buyerId === sub`.
- See [AUTHORIZATION.md](../AUTHORIZATION.md).

**Ownership is enforced twice (W6).** The route checks the actor, *and* the service function
re-checks the buyer against the order — every buyer-scoped service function does
(`order.buyerId !== buyerId` -> `notFound`, so existence never leaks). `addItemsToPaidOrder` used
to discard its actor (`void actorId`) and rely on the route alone; it now fails closed in the
service too, because it reserves stock and raises the order's payment — an IDOR there would move
another buyer's money.

**Post-checkout add-items safety gate.** The monolith must inject `isFeatureEnabled` into
`createOrderRoutes`; the service now returns **409 `FEATURE_FLAG_UNAVAILABLE`** when that
provider is missing and **409 `FEATURE_DISABLED`** when the effective
`add_items_after_checkout` flag is off. This is a fail-closed wiring safeguard, not the
request-scoped mutation idempotency fix. Keep the deployed effective kill switch verified as
off until [issue #229](https://github.com/mbaliram00-wq/faltu-project/issues/229) is resolved.

## Errors

| HTTP | When |
| --- | --- |
| 401 | No JWT |
| 400 | Zod validation (`VALIDATION_ERROR`) |
| 404 | Missing order, not owner, or illegal transition |

Envelope: [ERROR_HANDLING.md](../ERROR_HANDLING.md).

## Tests

| File | What |
| --- | --- |
| `state-machine.test.ts` | Transition graph |
| `access.test.ts` | Owner/admin |
| `order.test.ts` | Order service, lifecycle transitions, stock recovery, substitution and validation |

`pnpm test` from repo root.

## How to change this module

1. Prefer pure logic in `state-machine` / `access` / `service` with unit tests.
2. HTTP changes → update OpenAPI + API.md + matrix → `pnpm check:api-contract`.
3. Schema changes → `@faltu/db` + [DATA_MIGRATION.md](../DATA_MIGRATION.md).
4. Do not import `@faltu/modules/payment` or inventory (keep boundaries).

## Known limitations

- No stock validation on create.
- Rejects unknown product or product not in order store (400).
- Settlements (`SETTLED`) are admin-only via `PATCH /:id/status` ACL + guarded `POST /:id/settle` (admin/support/manager, store-scoped for manager).
- No domain events bus.
- Admin list with empty `buyerId` query yields empty list.

## Planned (not live)

Notifications on transition, Temporal saga, multi-store carts — see ROADMAP / SAGA_PATTERNS. Not implemented in this package.

## References

- [API.md](../API.md) · [ORDER_STATE_MACHINE.md](../ORDER_STATE_MACHINE.md) · [BACKEND_CANONICAL.md](../BACKEND_CANONICAL.md)
- [ADR-002](../adr/002-order-state-machine.md) · [ADR-005](../adr/005-paisa-arithmetic.md) · [ADR-010](../adr/010-order-status-codec.md) · [ADR-015](../adr/015-modular-monolith-first.md)

## Changelog

| Date | Notes |
| --- | --- |
| 2026-10-15 | ETERNAL_SPLIT Mode F partner controls: `merchantRejectOrder` (Zomato `order/reject`), `requestMerchantCancel`/`decideMerchantCancel` (MAC, Redis-parked), `expireUnacceptedOrders` (90 s acceptance SLA), `Order.prepMinutes`, `markProductsUnlisted` seam |
| 2026-08-10 | Return evidence (`evidence`, max 4 × 500, requires code or reason) on `requestReturn`; `REJECTED` terminal order state (`RETURN_REQUESTED → REJECTED`, ops admin/support only) driven via returns module `rejectOrder` dep; `canRejectReturn`/reject endpoint removed (single reject path via `/returns/:id/inspect` + `/returns/:id/resolve`) |
| 2026-07-25 | Module doc; status PATCH owner-or-admin; refined for Faltu Stage 1 |
