# supplier Module

**Last Updated:** 2026-10-14  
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
`coldChain`, `receivedAt`). Cold chain is a receiver flag on the receipt, not a
new stock status. Migration: `20261014120000_supplier_replenishment`.

## Composition rule

`applyReceipt` is injected at the monolith composition root as inventory
`restockLines`. The package has **no** dependency on `@faltu/modules/inventory`
(ADR-013) — it imports only `@faltu/db` and `@faltu/utils`.
