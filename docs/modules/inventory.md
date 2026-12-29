# Inventory Module

**Last Updated:** 2026-12-30
**Status:** Partial — Local [integration tests](../../packages/modules/inventory/src/inventory.integration.test.ts) exercised stock reservations and rollback. Production reconciliation remains unverified.
**Package:** `@faltu/modules/inventory` · **Path:** `packages/modules/inventory`
**Mount:** `/inventory` on `@faltu/monolith`
**HTTP contract:** [API.md](../API.md) · [API contract matrix](../API_CONTRACT_MATRIX.md)
**Related operational procedure:** [Inventory reconciliation operator runbook](../audit/inventory-reconciliation-operator-runbook-2026-11-09.md)

---

## Purpose and ownership

Inventory owns durable store stock balances and stock movement operations for grocery / quick-commerce stores. The PostgreSQL `StockSlot` table is the source of truth. The module does not own commercial order status; Order owns its canonical state machine and injects inventory effects through the monolith composition root.

Restaurant/menu stores (`Store.cuisine` is set) do not use grocery stock slots in the order-hook reconciliation path. Do not infer food-menu availability from `StockSlot`.

For a [grocery basket](cart.md#availability-at-checkout), `getBuyerStock` reads shared stock and that buyer's live holds in one query. Catalogue stock remains public availability only. Keyed checkout consumes each product's held portion and any required shared balance in one transaction. It writes one `HARD` increment per product and one journal for the basket. Fully held baskets retain the `promote` journal kind. Mixed and fresh reservations use `reserve`. A failed line rolls back the whole transaction. A retry must pass the buyer, claim, store and journal checks before reusing that effect.

## Current implementation

| Capability | Source of truth / implementation |
|---|---|
| Available / soft / hard / consumed balances | Prisma `StockSlot` |
| Reserve, release, consume and restock | Conditional quantity updates in Prisma transactions |
| Physical stock count and adjustment audit | `countLines` + `InventoryAdjustment`; each row records the JWT-derived operator (`actorId`, `actorRole`) and the optional request `reason` (≤200 chars). Rows written before attribution existed have null actor fields. A committed keyed retry is never re-attributed: the replay returns the recorded result, so a changed `reason` either conflicts (Redis replay layer hashes the body) or is ignored (durable-journal replay hashes only store and lines). No reviewer sign-off is stored — that remains a manual runbook control |
| Retry protection | Optional HTTP `Idempotency-Key` / `X-Idempotency-Key` plus durable `StockOperation` journal when a key is supplied |
| Order-hook replay identity | Stable operation keys supplied by Order through monolith injection |
| Store reconciliation | Read-only `reconcileStore`; it never changes stock |

**Lock acquisition:** Multi-SKU stock writes visit product IDs in ascending order; cycle-count writes do the same and SOFT expiry writes sort by store, product and row ID. This reduces lock-order inversions between concurrent requests but does not prove deadlock freedom (different slot statuses and overlapping workers still require PostgreSQL concurrency tests). Historical `StockOperation` request hashes and `response.lines` retain their existing merged-input ordering so keyed retries remain compatible. No financial, stock-count or order-state policy is changed by this ordering rule.

The `StockOperation.operationKey` field is unique. For a keyed operation, the stock mutation and journal row are written in the same PostgreSQL transaction. Reusing a committed key with a different request hash is rejected. Redis is a fast HTTP replay layer; it is not the durable stock journal.

Without an operation key, the service retains legacy behavior and does not create a durable journal row for that operation. Do not treat an unkeyed mutation as durably replay-safe.

## Stock model

`StockSlot` is unique by `storeId + productId + status + holderKey`.

| Status | Meaning |
|---|---|
| `AVAILABLE` | Units that can be sold / reserved |
| `SOFT` | Temporary per-holder cart hold; carries `reservedUntil` |
| `HARD` | Order reservation |
| `CONSUMED` | Units consumed by completed grocery fulfilment |

The current soft-hold duration is `SOFT_HOLD_MS = 60_000`. The monolith starts a bounded expiry sweep. The `version` field on `StockSlot` is not a substitute for the conditional quantity predicates used by the current mutation transactions.

Money is not stored here. Any item prices remain integer paisa in the relevant commerce/order records.

## HTTP surface

All routes are mounted below `/inventory`. Every route requires authentication. Store access is checked against the authenticated actor:

- `admin`: allowed by the inventory store guard.
- `partner`: ownership is checked against `Store.partnerId = user.sub`; the session `storeId` field is not the ownership source.
- `manager` / `supplier`: an active `Staff` row must match `storeId`, `userId`, role and a non-deleted user.
- Other roles: denied by `canManageStore`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/inventory/:storeId` | Store levels; optional `limit` and `productIds` filters |
| GET | `/inventory/:storeId/:productId` | One product's aggregate level |
| GET | `/inventory/:storeId/summary` | Store summary; optional bounded `lowThreshold` |
| GET | `/inventory/:storeId/adjustments` | Stock count adjustment audit rows |
| GET | `/inventory/:storeId/reconcile` | Read-only stock bucket, open-order aggregate shortfall, expired SOFT hold, terminal hook and substitution journal check |
| POST | `/inventory/:storeId/:productId/restock` | Add physically received units |
| POST | `/inventory/:storeId/count` | Record physical count for lines |
| POST | `/inventory/:storeId/reserve` | Move AVAILABLE to HARD |
| POST | `/inventory/:storeId/release` | Move HARD to AVAILABLE |
| POST | `/inventory/:storeId/consume` | Move HARD to CONSUMED |
| POST | `/inventory/:storeId/promote` | Promote the authenticated holder's SOFT holds to HARD |
| POST | `/inventory/:storeId/soft-reserve` | Create / increase a per-holder SOFT hold |
| POST | `/inventory/:storeId/release-soft` | Release the authenticated holder's SOFT hold |

**Ambiguous stock reservation outcomes:** `reserveLines` returns `false` only when a conditional AVAILABLE-stock update definitively found insufficient quantity (or the input was invalid). A connection failure, transaction failure, or unconfirmed commit with no matching journal record **throws** instead of being reported as insufficient stock. The caller must retry with its original `StockOperation.operationKey`; a matching committed journal is replayed without moving stock a second time. Do not mark a checkout/add-items intent terminal merely because the inventory database was unavailable. This guarantee applies to the journalled `reserveLines` path; it is not a substitute for a complete stock reconciliation or a deployed failure-injection test.

**Durable stock-operation replay identity:** The journal's existing request hash includes the store and request lines, but not the operation kind. A reservation and a release can therefore have identical hashes. On every replay (including after an ambiguous COMMIT), inventory now requires the recorded `kind` to match the intended movement: `reserve`, `release`, `restock`, `count`, `consume`, `soft-reserve`, `promote` or `release-soft`. A mismatched kind/hash fails with `IDEMPOTENCY_KEY_CONFLICT`; it must never be treated as evidence the requested stock movement ran. Existing hash values are preserved for compatibility. A committed row whose JSON response lacks a boolean `ok` fails closed with `STOCK_OPERATION_JOURNAL_INVALID` and requires operator investigation rather than guessed stock truth. Each product's merged quantity must fit PostgreSQL Int32 even when repeated in the request.

Mutation routes accept the optional `Idempotency-Key` header (legacy alias `X-Idempotency-Key`); accepted keys are 8–128 characters from `[A-Za-z0-9._:-]`. With Redis wired, the HTTP response replay is cached for 24 hours. The durable journal key is also passed to the service. A request-body mismatch under the same key is a conflict, not a new movement.

See the OpenAPI spec and contract matrix for exact request schemas and response bodies. This module document is not a substitute for those contracts.

## Order integration and stable hook keys

Order remains the owner of order state and history. In the current service:

| Order transition | Inventory effect | Operation key |
|---|---|---|
| `CANCELLED` | Release HARD to AVAILABLE | `{orderId}:CANCELLED` |
| `DELIVERED` | Consume HARD to CONSUMED | `{orderId}:DELIVERED` |
| `RETURNED` after `FAILED_DELIVERY` / `RE_ATTEMPT` | Release HARD to AVAILABLE | `{orderId}:RETURNED` |
| `RETURNED` after `RETURN_REQUESTED` | Restock returned lines to AVAILABLE | `{orderId}:RETURNED:restock` |

The order status and its `OrderEvent` are persisted through the Order repository's versioned transaction. The inventory hook is invoked afterwards through an injected function. These are not one cross-domain database transaction. If the order commit succeeds and the later stock operation fails, inspect the order, slot balances and exact journal key before taking action. A same-status PATCH retry now replays selected idempotent stock effects, including persisted substitution legs; it still does not create a new order event.

Substitutions aggregate all commercial lines for one source SKU into a single promote-or-reserve operation for the replacement and a separate release operation for the original product. Reconciliation aggregates persisted substituted lines the same way and validates those effects using the original journal keys. One source SKU mapped to multiple replacement SKUs is reported as ambiguous because the key format cannot prove that split. Post-checkout add-items now uses a durable request-scoped mutation record and per-request reserve/rollback keys. The read-only reconciliation scans the newest 500 mutation rows per store, validates immutable priced-line totals and reserve/promote plus required compensation journals, and reports missing or inconsistent effects; it does not modify stock.

## Reconciliation: exact scope and limitations

`GET /inventory/:storeId/reconcile` calls `reconcileStore`. It is read-only and returns:

- `storeId` and `checkedAt`;
- `discrepancies` for negative aggregate quantities, expired SOFT holds or SOFT holds with no expiry, aggregate HARD reservation shortfalls against active grocery-order demand, finalized short-pick lines without a persisted covering substitution, and missing/mismatched journal effects;
- `stuckOperations` for missing expected journal rows on terminal grocery hooks or substitution release legs, plus **potential** aged unlinked keyed create reservations. A terminal `createdAt` is the latest matching `OrderEvent.createdAt`; substitution release has `null`; a create reservation reports the durable claim's original `createdAt`. None proves when a stock effect failed.

The order reconciliation applies only when the store is treated as a grocery/dark-store store (no cuisine). It scans active order demand in `CREATED`, `PENDING_PAYMENT`, `PAYMENT_CONFIRMED`, `STORE_ACCEPTED`, `PICKING`, `PACKING`, `PACKED`, `ASSIGNED`, `PICKED_UP`, `IN_TRANSIT`, `FAILED_DELIVERY` and `RE_ATTEMPT`. It compares the sum of those current order lines by product with the shared HARD bucket and reports an aggregate shortfall only. `RETURN_REQUESTED` is excluded because delivery stock was already consumed. The terminal order-hook scan still covers `CANCELLED`, `DELIVERED` and `RETURNED`. The expected `RETURNED` path is derived from the latest matching `OrderEvent.fromStatus`; a persisted `ReturnRequest.orderItemIds` identifies legacy customer-return cases when the source event is absent. An eventless legacy row without a ReturnRequest remains ambiguous and is reported instead of assigning an invented stock effect.

New keyed stock mutations persist their exact merged `{ productId, quantity }` effect lines in `StockOperation.response.lines` in the same transaction as the slot mutation and journal row. Reconciliation now checks terminal journal `kind`, `status`, the effect snapshot's request hash, and the snapshot quantity map against the current order lines or selected return lines. A missing or malformed snapshot is reported as `stock_operation_effect_snapshot_missing`; old rows written before this snapshot was introduced are not silently treated as verified. Other discrepancy kinds include `stock_operation_store_mismatch`, `stock_operation_kind_mismatch`, `stock_operation_status_mismatch`, `stock_operation_hash_mismatch`, `stock_operation_quantity_mismatch`, `unexpected_stock_operation` and `return_stock_effect_ambiguous`.

For **keyed order creation**, the read-only report first inspects up to 500 newest `order:create:reserve:<SHA-256>` `StockOperation` journal rows **for the requested store**, each at least 15 minutes old. Only when those rows exist does it query up to 500 newest aged unlinked `OrderCreationIdempotency` claims across the legacy claim table (which has no `storeId`). It hashes each `(buyerId,key)` to match store journals, verifies the journal kind/status and `response.lines`/`requestHash`, and reports `potential_unlinked_create_reservation`. **Both the claim and stock effect must be mature**: an old claim with a new reservation is not reported as orphaned. Cap warnings show that the report is incomplete; no cross-store claim counts or claim identities appear in the response. The scan is bounded, not exhaustive, and races with active order commits remain possible. A deleted claim, later compensation, an unkeyed reserve, or a matching record outside either page cannot be ruled out. **Never release HARD stock or delete a claim automatically**; operators must compare the order, claim, journal, stock buckets and physical count before separately approved compensation.

**This is not a complete inventory ledger reconciliation.** The current implementation still does not:

- compare SOFT holds with cart-line demand: `StockSlot` has no durable cart-line relation;
- reconcile the stock/payment consequence of a short pick. The report flags finalized short picks that remain absent from the order item quantity or a recorded substitution; it does not alter the order, release HARD stock, or calculate a refund;
- prove that every open order owns its specific share of the shared HARD bucket; standalone reserve calls and other unattributed HARD holds can mask an individual order shortfall, so only aggregate shortfalls are reported;
- reconcile payment-ledger and final order-line outcomes for completed add-items requests independently; the stock report validates their durable request/stock journals but does not prove money movement or physical fulfillment;
- scan more than the latest 500 add-items mutation rows in a single report; a cap discrepancy explicitly signals older rows need a paged audit;
- prove a physical stock count;
- repair stock balances or replay a missing operation.

The snapshot is evidence of the request that was journaled, not proof that a real-world count happened. An empty report therefore does not prove that every stock balance is correct or every inventory effect is complete. Never auto-adjust or replay stock solely because this endpoint returned a discrepancy.

## Tests and verification

Current test files include:

- `packages/modules/inventory/src/inventory.test.ts`
- `packages/modules/inventory/src/inventory.integration.test.ts`
- `packages/modules/inventory/src/inventory-stress.integration.test.ts`
- `packages/modules/inventory/src/inventory-http.integration.test.ts`
- `packages/modules/inventory/src/routes-idempotent.test.ts`

The existence of these tests is not a current-head pass. The latest GitHub Actions retry at the audited head failed before runner allocation and executed zero steps. Run the guarded integration suite against a dedicated disposable PostgreSQL/Redis test environment after CI runner allocation is restored.

## Change rules

1. Keep Inventory and Order as separate domain owners. Cross-domain calls are wired in `apps/backend/monolith/src/server.ts`.
2. Keep each stock mutation and its supplied `StockOperation` journal row in the same Prisma transaction.
3. Keep operation keys stable and request hashes checked on replay.
4. Do not use a status replay to imply an inventory hook was re-executed.
5. Keep reconciliation read-only until a separately reviewed, audited repair workflow exists.
6. For any HTTP route change, update OpenAPI, `docs/API.md` and `docs/API_CONTRACT_MATRIX.md`, then run `pnpm check:api-contract`.
7. For schema or migration changes, involve the data-migration reviewer and test only against a guarded disposable database.

## References

- [Inventory service](../../packages/modules/inventory/src/service.ts)
- [Inventory routes and authorization](../../packages/modules/inventory/src/routes.ts)
- [Order transition service](../../packages/modules/order/src/service.ts)
- [Order repository and OrderEvent transaction](../../packages/modules/order/src/repository.ts)
- [Order state machine](../../packages/modules/order/src/state-machine.ts)
- [Prisma schema](../../packages/db/prisma/schema.prisma)
- [Inventory audit / recovery procedure](../audit/inventory-reconciliation-operator-runbook-2026-11-09.md)
- [API contract](../API.md) · [API contract matrix](../API_CONTRACT_MATRIX.md)
