# Final navigation

**Status:** Partial
**Date:** 2026-10-07

## Rule

Role selects the queue. It does not rebuild the tab bar.

Header on every screen, always: person name, store name. If either is unknown, say unknown. Do not show an 8-character id as the only store label once `store.name` is loaded.

Store chip is a label during an open pick, pack, or count. Not a switcher in that state.

## Floor

No tabs. One list, or one task. Back goes to the locked task, not to a catalog.

Primary gesture is the same on every line: confirm, missing, substitute. Do not change the gesture by role.

## Manager

Two destinations, not five: Exceptions, Store intake. Order detail is a push, not a tab.

Earnings is not on this device's first path. Money on a shared handset is a leak. Owner surface may show store health without a payout ledger until a permission exists.

## Inventory

Count, Replenish, Catalog. Three. Catalog search is server-side. Never mount 5,000–10,000 SKUs.

## Owner

One list. Tap enters a store. Entry is blocked if this user has an open floor task or count.

## Session switch

Explicit. Passcode or PIN per person. Revoke previous token. If a task is open, the only actions are resume or abandon (abandon is a server release of the lock, not a silent drop).

## Not selected

Bottom tabs Home / Orders / Stock / Earnings / More as the product IA. That is the current app. It stays until implementation is approved. It is not the target.

Deep link into picker-mobile from dark-store-mobile: not approved. Two binaries today is a fact. Target is one install with split surfaces. Migration is an implementation dependency, not a reason to keep the picker outside the product model.
