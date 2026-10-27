# 05 — Dark-store UX

**Status:** Planned

No dark-store floor was observed outside Faltu code. `packages/modules/darkstore` is **site recommendation for admin/ops**, not a store-operator UI. Do not confuse it with this app.

FACT: Faltu store is a `Store` row (name, location, `isOpen`, partnerId, lat/lng). Products hang off `storeId`. Stock is `StockSlot` (quantity + AVAILABLE/SOFT/HARD/CONSUMED), not a bin.

Dark-store UX that would be false today:

- walk path / zone pick
- staging location
- pack bench scan
- rider bay

RECOMMENDATION: dark-store UX for v1 = time pressure + exception list + truthful stock. Not a map.

Store status the UI may show without new states:

| Signal | Source today | UI |
|---|---|---|
| Open / forced closed | `Store.isOpen`, payload `openNow` | not shown in dark-store-mobile |
| Live socket | ws status | LiveDot |
| Degraded API | supply/statements catch | "Not available" empty state |

BUSY / PAUSED / DEGRADED as first-class store states are **not in the schema**. Do not draw them until the server has them. `isOpen=false` is the only manual availability switch found.
