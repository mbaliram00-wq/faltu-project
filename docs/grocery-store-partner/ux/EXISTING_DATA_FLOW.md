# Existing data flow

**Status:** Partial
**Date:** 2026-10-07

1. JWT in AsyncStorage `faltu_partner_token`.
2. `api.me()` → `storeId`. Missing storeId → no catalog/stock.
3. Parallel fetch: orders, products, inventory, dispatch, store. Supply, statements, notifications best-effort.
4. Mutations then reload. Restock refreshes inventory only.
5. WS `order.status` → full `load()`.
6. 60s poll + foreground wake.

No client cache. No offline queue. Conflict string: `STALE_ORDER_VERSION`.

Picker progress: in-memory/device map (`pickedQty`). Not the server `PicklistItem.picked` column.

API client, not Firestore.
