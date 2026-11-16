# Inventory Reconciliation — Operator Runbook

**Date:** 2026-11-09
**Status: Partial** — documents the current read-only check and safe investigation steps. A dedicated repair endpoint does not exist in the current source.
**Applies to:** grocery / quick-commerce stores using `StockSlot`; not restaurant menu availability.

## 1. Safety boundary

The current endpoint is a detector, not a repair tool. It does not mutate stock.

Do not:
- update `StockSlot` or `StockOperation` directly in a production database;
- retry a generic order status transition to force the inventory hook to run;
- issue release, consume, restock or count operations without confirming the intended physical and ledger effect;
- infer the inventory-hook attempt time from `stuckOperations[].createdAt`; it is only the latest matching terminal `OrderEvent.createdAt`, or `null` for legacy orders without a matching event;
- treat an empty report as proof that all reservations and order lines reconcile.

The order transition and inventory mutation are separate commits. The status route returns an already-committed same-status order without executing the hook again. This prevents duplicate effects but means a request retry is not a repair procedure.

## 2. Access and execution

`GET /inventory/:storeId/reconcile` requires a JWT and the inventory store-access guard:

- admin is allowed;
- partner access is checked against the database `Store.partnerId`;
- manager/supplier access requires an active `Staff` mapping for the store, authenticated user and matching role.

Use a short-lived operator token and do not paste it into tickets, logs or chat.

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
- `discrepancies[]`: negative aggregate quantities plus any terminal-journal metadata mismatch that can be proven from the persisted operation snapshot;
- `stuckOperations[]`: expected operation keys absent for selected terminal grocery orders, with the source OrderEvent time or `null` for legacy orders without that event.

New keyed stock movements store `response.lines` (merged product/quantity effects) in the same transaction as the stock mutation and StockOperation row. The read-only check validates the expected store, operation kind, committed state, request hash against the snapshot, and snapshot quantities against the current order / selected customer-return lines. Rows with a different `storeId` are reported as `stock_operation_store_mismatch`. Older rows with only `{ ok: true }` are reported as `stock_operation_effect_snapshot_missing`; they need manual review and are not automatically accepted as valid.

The current terminal-hook scan covers grocery/dark-store orders in these statuses:

| Order status | Expected key | Expected operation kind |
|---|---|---|
| `CANCELLED` | `{orderId}:CANCELLED` | release |
| `DELIVERED` | `{orderId}:DELIVERED` | consume |
| `RETURNED` after failed delivery / re-attempt | `{orderId}:RETURNED` | release |
| `RETURNED` after post-delivery return | `{orderId}:RETURNED:restock` | restock |

For `RETURNED`, the current implementation accepts either the release key or the restock key.

**Coverage limits:** this endpoint still does not compare HARD/SOFT totals to open order demand, does not scan add-item or per-substitution operation keys, does not prove a physical count, and does not repair or replay stock. It also skips menu stores. For a stuck key, `createdAt` is the latest matching terminal `OrderEvent.createdAt` (the order-status transition time), or `null` if that legacy order has no matching event. It is not an inventory-hook attempt timestamp. A `stock_operation_effect_snapshot_missing` discrepancy means the historical journal cannot prove its own effect quantities; do not backfill or mutate stock from inference.

## 4. Investigation sequence

For each discrepancy:

1. Record the store ID, report timestamp, discrepancy kind/detail, and exact operation key. Limit ticket contents to necessary operational identifiers; do not copy buyer addresses or phone numbers.
2. Extract the order UUID from the operation key prefix (before the first colon) and inspect the order's current status and item quantities through the authorized order/support workflow.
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

The current source has no dedicated, audited endpoint to replay a failed order-owned stock hook. Do not attempt a same-status PATCH: it returns the existing order and deliberately skips the hook. Do not simulate the order-owned key through a generic inventory route; its HTTP idempotency key is namespaced differently.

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

Before relying on reconciliation as a stock/order ledger, extend it with tested coverage for:

1. order demand versus SOFT/HARD reservation totals, with explicit handling for partial pick/substitution;
2. add-item and multiple substitution operations using stable per-operation identities;
3. journal row kind/status/hash and expected quantity validation;
4. clear distinction between report time and source-operation time;
5. actionable discrepancy age, owner and resolution audit;
6. fault injection for state-commit success followed by inventory-effect failure;
7. a narrowly scoped repair workflow with operator authorization and durable idempotency, or an explicit policy that all repairs remain manual and audited.

Keep the existing reconciliation endpoint read-only. Any repair endpoint or schema change requires Order, Fulfilment, Security, Migration Review and independent QA approval.

## References

- [Inventory module contract](../modules/inventory.md)
- [Inventory routes and store authorization](../../packages/modules/inventory/src/routes.ts)
- [Inventory service and reconciliation implementation](../../packages/modules/inventory/src/service.ts)
- [Order transition service](../../packages/modules/order/src/service.ts)
- [Order repository and OrderEvent transaction](../../packages/modules/order/src/repository.ts)
- [Prisma schema](../../packages/db/prisma/schema.prisma)
- [Current architecture audit](./architecture-audit-2026-11-09.md)
