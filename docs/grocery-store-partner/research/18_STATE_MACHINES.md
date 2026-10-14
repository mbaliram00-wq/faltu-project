# 18 — State machines

**Status:** Implemented (server). Partner UX mapping Partial.

Server order transitions (`packages/modules/order/src/state-machine.ts`). Do not add states in the client.

| From | To |
|---|---|
| CREATED | PENDING_PAYMENT, CANCELLED |
| PENDING_PAYMENT | PAYMENT_CONFIRMED, CANCELLED |
| PAYMENT_CONFIRMED | STORE_ACCEPTED, CANCELLED |
| STORE_ACCEPTED | PICKING, CANCELLED |
| PICKING | PACKED, CANCELLED |
| PACKED | ASSIGNED, CANCELLED |
| ASSIGNED | PICKED_UP |
| PICKED_UP | IN_TRANSIT |
| IN_TRANSIT | DELIVERED, FAILED_DELIVERY |
| FAILED_DELIVERY | RE_ATTEMPT, RETURNED |
| RE_ATTEMPT | IN_TRANSIT, RETURNED |
| DELIVERED | RETURN_REQUESTED |
| RETURN_REQUESTED | RETURNED, REJECTED |
| CANCELLED | REFUNDED |
| REFUNDED / RETURNED | SETTLEMENT_PENDING |
| SETTLEMENT_PENDING | SETTLED |
| SETTLED / REJECTED | — |

Brief states `NEW`, `READY`, `RIDER_ARRIVING`, `HANDED_OVER`, `COMPLETED` are **not** server states. Map:

| Brief | Server | Partner CTA |
|---|---|---|
| NEW | PAYMENT_CONFIRMED | Accept. Decline = cancel |
| ACCEPTED | STORE_ACCEPTED | none here. Picker starts |
| PICKING | PICKING | none here |
| PACKING / READY | PACKED | Dispatch offer/assign |
| RIDER_ARRIVING | — | do not create |
| HANDED_OVER | PICKED_UP | read-only |
| COMPLETED | DELIVERED then SETTLED | read-only |

Labels: `statusLabel()` in `@faltu/utils/ops`. Reuse. Do not invent a second map.

Appearance: existing `statusTone` + text pill. Timer: only for `PAYMENT_CONFIRMED` age vs SLA. Other states use relative time, not a fake countdown.

Permissions: accept/decline = partner token. Start pick/pack = picker app. Return complete = admin/support. Notifications: WS announce on new PAYMENT_CONFIRMED. Recovery: reload. Stale version string. No offline recovery.

## Inventory states

UI buckets from available qty, not schema enums:

| UI bucket | Rule | CTA |
|---|---|---|
| AVAILABLE | available > 5 | none |
| LOW_STOCK | 1–5 | restock |
| OUT_OF_STOCK | ≤ 0 | restock |
| RESERVED | not shown | do not invent a pill until API field is confirmed on the mobile type |
| DAMAGED / EXPIRED / MISMATCH | no schema | no pill |

StockSlot status (AVAILABLE/SOFT/HARD/CONSUMED) is reservation machinery, not a store-floor damage state. Do not relabel SOFT as "reserved for customer" in UI without reading the inventory service. Unconfirmed. Left unstated.

## Store states

| Brief | Reality |
|---|---|
| OPEN | `isOpen` true and city hours → `openNow` |
| CLOSED | `isOpen` false or outside hours |
| PAUSED / BUSY / OFFLINE / DEGRADED | not in schema |

Partner does not render open/closed. Socket live/syncing is the only health chip.

Recovery: if `openNow` is null, say unknown. Do not guess open.
