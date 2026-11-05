# Supplier module

**Last Updated:** 2026-11-04
**Status:** Implemented; PostgreSQL integration verification pending
**Package:** `@faltu/modules/supplier`
**Mount:** `/supplier`

## Overview

ETERNAL_SPLIT supply — the grocery replenishment workflow. Partners raise
replenishment requests; authorized store users receive goods. The supplier
module remains decoupled from inventory: the monolith injects the stock writer
through `applyReceipt`.

## Receiving lifecycle

A receipt must carry a client-generated `receiptId` (8–128 safe characters).
Persist it before sending and reuse the same ID and payload on every retry.
The supplier web app stores the attempt before the network request and removes
it only after success.

The service reserves quantity under a PostgreSQL row lock. Both `PENDING`
and `COMMITTED` receipts consume the request's quantity limit. It rejects a
new receipt that would exceed the remaining unclaimed quantity, including
cumulative partial receipts.

After the claim commits, inventory restocking runs through the durable
`StockOperation` journal using `supplier-receipt:<receiptId>`. The receipt
then transitions to `COMMITTED` and the replenishment status is recalculated
from the cumulative committed quantity. If the process fails after stock
commits but before receipt finalization, retrying the same `receiptId` replays
the stock journal and safely completes the receipt without duplicating stock.

The replenishment list returns `receivedQuantity`, `pendingQuantity`,
`remainingQuantity`, and `pendingReceipts`, allowing the partner UI to show
partial progress and retry pending receipt claims.

## Fulfilment fork

A store with `cuisine` set is a restaurant (Mode F): it owns its own food and
has no sellable `StockSlot` rows. Receipts remain auditable (including the
cold-chain flag), but the inventory restock is skipped.

## Storage and migration

`ReplenishmentRequest` records the requested store, product, quantity and
lifecycle status. `InboundReceipt` stores each physical receipt, its quantity,
cold-chain flag and `PENDING|COMMITTED` processing status. The additive
migration `20261104190000_supplier_receipt_claims` backfills existing rows as
`COMMITTED` and defaults future claims to `PENDING`.

`applyReceipt` is injected by the monolith as inventory `restockLines`, with
the stable StockOperation key. The supplier package does not import
`@faltu/modules/inventory` (ADR-013).
