# 10 — Inventory UX

**Status:** Partial

Shipped: stock tab search calls `listStoreProducts(storeId, { q, limit: 40 })`. All/Low/Out filter that page only. Home low/out counts walk inventory rows, not the product page.

## What the system can answer now

| Question | Answer today | Class |
|---|---|---|
| What do I have? | `listStoreInventory` available, joined to product name | FACT |
| What is low? | available ≤ 5 and > 0 (`stockAlerts`) | FACT. Threshold hardcoded, not a reorder point |
| What is missing? | available ≤ 0 counted out | FACT for on-hand. Not "missing from shelf vs system" except picker short-pick copy |
| What should I replenish? | no demand, no lead time, no PO | cannot answer |
| Where is it? | no bin | cannot answer |

StockSlot statuses: AVAILABLE, SOFT, HARD, CONSUMED. Partner UI shows a single available number. Reserved/held is not explained. P1: show available vs reserved if the API already returns both (`InventoryLevel`). Do not invent damaged/expired rows. Schema has no damaged/expired status.

Adjust: restock +10 or +50. No absolute set, no reason code. P0 for accuracy: a +50 mis-tap corrupts stock. RECOMMENDATION: restock must ask quantity + reason before any new UI. Current buttons stay until that contract exists. Do not add cycle count, transfer, receive as screens in this gate.

Low-stock Home card links by copy only ("Restock from the Stock tab"). Not a deep link. P2.
