# Inventory Reconciliation — Operator Runbook

**Date:** 2026-11-09
**Status: Partial** — documents the current read-only check and safe investigation steps. A dedicated repair endpoint does not exist in the current source.
**Applies to:** grocery / quick-commerce stores using `StockSlot`; not restaurant menu availability.

## 1. Safety boundary

The current endpoint is a detector, not a repair tool. It does not mutate stock.

Do not:
- update `StockSlot` or `StockOperation` directly in a production database;
- use a different order status transition or a generic inventory route to simulate an order-owned stock effect;
- issue release, consume, restock or count operations without confirming the intended physical and ledger effect;
- infer the inventory-hook attempt time from `stuckOperations[].createdAt`: terminal hooks use the latest matching `OrderEvent.createdAt`, substitution release can be `null`, and a potential unlinked create reservation uses the source claim `createdAt` (not the stock journal creation time);
- treat an empty report as proof that all reservations and order lines reconcile.

The order transition and inventory mutation are separate commits. A same-status `PATCH /orders/:id/status` retry now invokes bounded recovery for the original terminal stock-operation keys and persisted substitution reserve/release legs. Existing `StockOperation` keys make committed effects no-ops and reject changed payloads. This is a narrowly scoped recovery path, not a general repair facility: it does not recover post-checkout add-items, unkeyed legacy effects, physical counts or unexplained stock discrepancies.

## 2. Access and execution

`GET /inventory/:storeId/reconcile` requires a JWT and the inventory store-access guard:

- admin is allowed;
- partner access is checked against the database `Store.partnerId`;
- manager/supplier access requires an active `Staff` mapping for the store, authenticated user and matching role.

Use a short-lived, role-authorized token and do not paste it into tickets, logs or chat. A same-status retry must still pass normal order ownership/store authorization; do not use another user's or store's order ID as a recovery selector.

```bash
export API_BASE="http://localhost:3000"
export STORE_ID="<store-uuid>"

curl --fail --silent --show-error \
  "$API_BASE/inventory/$STORE_ID/reconcile" \
  -H "Authorization: Bearer $TOKEN"
```

Use the same command against the approved operational environment only through the organization's normal access process. This audit did not access staging or production.

## 3. Interpret the response correctly

The response contains:

- `storeId`, `checkedAt`;
- `discrepancies[]`: negative aggregate quantities, expired/missing-expiry SOFT holds, aggregate open-order HARD shortfalls, finalized short-pick lines without a covering substitution, missing substitution reserve operations, and journal metadata/effect mismatches;
- `stuckOperations[]`: expected operation keys absent for selected terminal grocery orders or substitution release legs, and **potential** unlinked create-reservation journals. Terminal entries use the source OrderEvent time or `null`; substitution entries use `null`; create-reservation entries use the original claim timestamp. None is proof of a completed stock compensation.

New keyed stock movements store `response.lines` (merged product/quantity effects) in the same transaction as the stock mutation and StockOperation row. The read-only check validates the expected store, operation kind, committed state, request hash against the snapshot, and snapshot quantities against the current order / selected customer-return lines. Rows with a different `storeId` are reported as `stock_operation_store_mismatch`. Older rows with only `{ ok: true }` are reported as `stock_operation_effect_snapshot_missing`; they need manual review and are not automatically accepted as valid.

The current terminal-hook scan covers grocery/dark-store orders in these statuses:

| Order status | Expected key | Expected operation kind |
|---|---|---|
| `CANCELLED` | `{orderId}:CANCELLED` | release |
| `DELIVERED` | `{orderId}:DELIVERED` | consume |
| `RETURNED` after failed delivery / re-attempt | `{orderId}:RETURNED` | release |
| `RETURNED` after post-delivery return | `{orderId}:RETURNED:restock` | restock |

For `RETURNED`, the current implementation accepts either the release key or the restock key.

**Coverage limits:** the check compares aggregate HARD quantity to current open-order demand and reports only aggregate shortfalls. It also flags finalized picklist short quantities that are not covered by a persisted substitution; this is an exception signal only, not evidence that the quantity was released or refunded. It cannot prove per-order allocation because HARD is a shared bucket and the standalone reserve endpoint can create unattributed HARD holds. It does not compare SOFT totals to cart demand because no durable cart-line relation exists; it only reports expired SOFT rows or missing expiry. It validates substitution replacement promote/reserve and old-product release journals. Post-checkout add-items now has a durable buyer/order/request mutation row; the report validates its priced lines, request-bound stock key, reserve/promote journal and compensation release journal. It scans at most the newest 500 mutation rows per store and reports that cap explicitly. It does not prove the payment ledger and order-line append against external PSP truth, and it cannot prove every historical action where an operation key was not supplied or the order row was not updated. The endpoint does not prove a physical count and does not repair or replay stock. It skips menu stores. A terminal `createdAt` is the source OrderEvent transition time, not an inventory-hook attempt timestamp. A substitution release has no recorded source-attempt time and is reported with `null`. A `stock_operation_effect_snapshot_missing` discrepancy means the historical journal cannot prove its own effect quantities; do not backfill or mutate stock from inference.

### Potential unlinked keyed order-creation reservations

A `potential_unlinked_create_reservation` finding is a **triage signal**, not an authorization to remove a HARD hold. The detector examines up to 500 newest aged keyed-create journals **for the requested store**, then correlates at most 500 newest old pending claims from the legacy global claim table. Both the claim and journal must be at least 15 minutes old. It emits `unlinked_create_reservation_scan_capped` if either page cannot be treated as complete. An old claim with a recent reservation is intentionally not classified.

The journal's `order:create:reserve:<SHA-256>` key is derived from the buyer ID and idempotency key. It does **not** encode an order UUID. Do not guess or reverse customer identifiers. Use approved, restricted ledger/audit access to correlate the hashed key with the exact buyer-scoped `OrderCreationIdempotency` claim, and verify the claim's current `orderId`, `createdAt` and `updatedAt`. A claim may have been linked, reclaimed or retried after the read-only report's snapshot.

Before authorizing a separate recovery design, the Order Lifecycle and Fulfilment reviewers must verify the corresponding commercial order and all current `StockOperation` records (`kind`, `status`, `requestHash`, `response.lines`, `createdAt`), the physical quantity and any competing in-flight requests. Escalate disagreements to Security/Operations. Do not use `POST /inventory/:storeId/release`, cycle counts, a new idempotency key or a same-status order PATCH to compensate a suspected **create-time** orphan.

**Known detection gap:** unlinked claims have no durable `storeId` and the stock-operation key is one-way. The capped global correlation may miss claims; deleted/reclaimed claims or their old journal effects may also be missed. A durable store-scoped request/stock ownership relation and fenced, audited repair workflow are future schema/design work, not implemented here.

## 4. Investigation sequence

For each discrepancy:

1. Record the store ID, report timestamp, discrepancy kind/detail, and exact operation key. Limit ticket contents to necessary operational identifiers; do not copy buyer addresses or phone numbers.
2. For terminal/substitution keys, extract the source order UUID from the operation key prefix and inspect the commercial order through the authorized workflow. **Exception:** `order:create:reserve:<sha256>` is a hashed buyer/key identity and contains **no reversible order UUID**. Do not treat its prefix as an order ID, attempt to brute-force buyer keys, or paste the raw claim's buyer/key into tickets.
3. Inspect the order's append-only `OrderEvent` history. Confirm when the relevant terminal status committed and which actor initiated it.
4. Inspect the matching `StockSlot` rows for every affected product and status. Include `holderKey` and `reservedUntil` when interpreting SOFT holds.
5. Inspect the exact `StockOperation.operationKey` row, if present. Compare `kind`, `status`, `requestHash`, `response` and timestamps; do not assume key presence proves the intended quantities moved.
6. Review `InventoryAdjustment` rows for physical counts around the same time. A count adjustment is not evidence that an order hook ran.
7. Write down the expected movement, observed movement, evidence and remaining uncertainty before considering any action.

### Read-only SQL examples

Run only through the approved read-only database role. Substitute validated UUID literals and use transactions/read-only sessions according to the operational policy.

```sql
-- Current commercial state
SELECT "id", "storeId", "status", "version", "updatedAt"
FROM "Order"
WHERE "id" = '<order-uuid>';

-- Append-only status history
SELECT "id", "fromStatus", "toStatus", "actorId", "createdAt"
FROM "OrderEvent"
WHERE "orderId" = '<order-uuid>'
ORDER BY "createdAt" ASC, "id" ASC;

-- Stock buckets for a product
SELECT "id", "storeId", "productId", "status", "quantity",
       "holderKey", "reservedUntil", "updatedAt"
FROM "StockSlot"
WHERE "storeId" = '<store-uuid>'
  AND "productId" = '<product-uuid>'
ORDER BY "status", "holderKey";

-- Exact operation journal row
SELECT "id", "operationKey", "storeId", "kind", "status",
       "requestHash", "response", "createdAt", "updatedAt"
FROM "StockOperation"
WHERE "operationKey" = '<exact-operation-key>';

-- Physical-count audit around the incident
SELECT "id", "storeId", "productId", "fromQty", "toQty",
       "delta", "createdAt"
FROM "InventoryAdjustment"
WHERE "storeId" = '<store-uuid>'
  AND "productId" = '<product-uuid>'
ORDER BY "createdAt" DESC
LIMIT 50;
```

Do not run write statements from this procedure.

## 5. Resolution policy

### Missing operation journal row

A missing row is a signal to investigate, not proof that no stock movement occurred. Confirm the current slot quantities, order lines, order event and any related adjustments.

The current source has a **bounded** recovery path for terminal journalled effects: a normally authorized same-status `PATCH /orders/:id/status` triggers `reconcileCommittedStockEffects` to retry its deterministic keys, as confirmed in the mounted order route. It is **not** a general inventory repair tool and **does not** recover an unlinked order-create reservation or explain whether it is safe to release HARD. Do not simulate an order-owned key through a generic inventory route; its HTTP idempotency key is namespaced differently.

Escalate to the Order Lifecycle and Commerce Fulfilment owners. A repair must be designed around:
- exact order and item identity;
- confirmed before/after quantities;
- stable operation identity and request hash;
- transactionally recorded journal evidence;
- authorization, actor and reason audit;
- retry and duplicate-execution behavior;
- regression tests against isolated PostgreSQL.

Until that tooling exists, no automated correction is authorized by this runbook.

### Physical count variance

A trained store operator must perform and record a real physical count before using the existing `POST /inventory/:storeId/count` workflow. It accepts counted product quantities and writes `InventoryAdjustment` audit records. It is a physical count workflow, not a shortcut for replaying an order release, consume or return.

Use a new valid idempotency key for a distinct count operation. Reuse the same key only for a retry of the same request body. Never reuse a previous count key with changed quantities.

### Negative quantity

Escalate immediately to the inventory owner and operations lead. Determine whether the negative value is an actual persisted slot quantity, a data/schema problem or a report defect. Do not offset it with a speculative adjustment. If active selling could compound a confirmed stock error, operations should apply the approved store-intake control while investigation continues.

## 6. Incident record

Capture:

- incident/ticket ID and UTC timestamp;
- store ID and affected product IDs;
- order ID and terminal status, when applicable;
- exact operation key and journal row (or absence);
- relevant OrderEvent timestamps;
- slot quantities by status before and after any approved action;
- relevant InventoryAdjustment IDs;
- action, reason, operator and reviewer;
- retry/idempotency key reference (never bearer tokens or secrets);
- unresolved uncertainty and follow-up owner.

## 7. Required engineering follow-up

Remaining work before treating this as a complete stock/order ledger:

1. Add request-scoped durable identities to post-checkout add-item mutations (#229), then reconcile every add-items operation and its compensation path.
2. Persist durable attribution for HARD reservations if per-order allocation must be proved; the current shared HARD bucket cannot prove which order owns an excess hold.
3. Add durable cart-line attribution only if the product needs SOFT-to-cart-demand reconciliation; current SOFT expiry checks are read-only and do not infer cart contents.
4. Add actionable discrepancy age, owner and resolution audit.
5. Extend PostgreSQL concurrency/fault-injection proof to add-items and substitution crash boundaries.
6. Decide whether repairs remain manual or need a narrowly scoped, authorized, idempotent operator workflow with independent review.

Keep the existing reconciliation endpoint read-only. Any repair endpoint or schema change requires Order, Fulfilment, Security, Migration Review and independent QA approval.

## References

- [Inventory module contract](../modules/inventory.md)
- [Inventory routes and store authorization](../../packages/modules/inventory/src/routes.ts)
- [Inventory service and reconciliation implementation](../../packages/modules/inventory/src/service.ts)
- [Order transition service](../../packages/modules/order/src/service.ts)
- [Order repository and OrderEvent transaction](../../packages/modules/order/src/repository.ts)
- [Prisma schema](../../packages/db/prisma/schema.prisma)
- [Current architecture audit](./architecture-audit-2026-11-09.md)
