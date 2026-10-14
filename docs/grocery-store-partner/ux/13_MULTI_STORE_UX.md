# 13 — Multi-store UX

**Status:** Partial
**Date:** 2026-10-07

Header always: store name + person name. Unknown stays the word unknown. Not an 8-char id once `store.name` has loaded.

Switcher is not on the pick line. Owner list → enter → new store-scoped token, previous revoked. Blocked during open pick, pack, or count.

List is grants for this person, not every store. Square location scope is the pattern (FACT).

Price, stock, location, count: per store. `Product.storeId` is per store today (FACT). No silent global price write.

All-store view: late count and accepting flag only. No SKU embed. Aggregated charts: later, and only if a number changes an action.
