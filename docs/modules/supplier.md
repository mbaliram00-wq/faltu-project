# supplier Module

**Last Updated:** 2026-11-04
**Status: Implemented**
**Package:** `@faltu/modules/supplier`
· **Mount:** `/supplier`

## Overview

ETERNAL_SPLIT supply — the Hyperpure-shaped leg. Partners raise replenishment
requests when a store SKU crosses its reorder point; receiving goods against a
request is the **only** writer of retail stock.

## Fulfilment fork

A store with `cuisine` set is a restaurant (Mode F): it owns its own food and
has no `StockSlot` rows, so its receipt is audit-only (the row is still written
for cold-chain traceability, no stock is added). The `isMenuStore` predicate is
injected by the monolith — this package never reads `Store`.

## Files

`packages/modules/supplier/src/` — routes, service, test.

## Storage

`ReplenishmentRequest` (`storeId`, `productId`, `quantity`, `status`
`OPEN|RECEIVED|CANCELLED`) and `InboundReceipt` (`requestId`, `quantity`,
`coldChain`, `status`, `receivedAt`). `PENDING` receipts reserve quantity;
`APPLIED` receipts have completed the inventory journal operation. Existing
legacy receipts migrate to `APPLIED`. The `requestId,status` index supports
remaining/applied quantity reporting. Migrations:
`20261014120000_supplier_replenishment` and
`20261104180000_supplier_receipt_claim_status`.

## Receiving invariants

- The request row is locked in PostgreSQL before a new receipt claim. The sum
  of all receipt rows, including PENDING, must remain at or below the requested
  quantity.
- A PENDING claim blocks the same units from another receipt ID.
- Inventory restock is committed with the durable StockOperation journal key
  `supplier-receipt:<receiptId>`. If the process crashes after the stock
  commit, retry replays the journal and finalizes the receipt without a second
  stock increment.
- The request becomes RECEIVED only when APPLIED quantity reaches the requested
  quantity. PENDING receipt IDs are returned in the replenishment list for
  explicit retry.
- Clients must persist a stable receiptId (or Idempotency-Key) across retries.
  The supplier web UI stores this ID locally and clears it only after success.

## Composition rule

`applyReceipt` is injected at the monolith composition root as inventory
`restockLines`. The package has **no** dependency on `@faltu/modules/inventory`
(ADR-013) — it imports only `@faltu/db` and `@faltu/utils`.
