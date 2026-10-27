# 06 — Order UX

**Status:** Partial
**Date:** 2026-10-07

Grocery only. Server machine stays canonical (`packages/modules/order/src/state-machine.ts`). UX labels are not new enums.

| UX label | Server today | CTA | If missing |
|---|---|---|---|
| NEW | PAYMENT_CONFIRMED | Accept. Decline = cancel + confirm | — |
| ACCEPTED | STORE_ACCEPTED | Assign pick. Do not start walk here if a picker exists | — |
| PICKING | PICKING | Floor only | — |
| PACKING | no separate state | Do not invent. Pack work happens before PACKED | Backend only if pack must be distinct |
| READY | PACKED | Dispatch / rider pickup | — |
| RIDER_ARRIVING | none | Do not show | Field required before a chip |
| HANDED_OVER | PICKED_UP | Read-only for store | — |
| COMPLETED | DELIVERED | Read-only | — |

Exceptions: unavailable, substitution pending, partial, delayed, rider delayed, customer unavailable, cancelled, payment failed.

Show an exception only when the server has a code. Otherwise the row is a normal status. Do not infer "rider delayed" from age alone. Age vs `slaMinutes` is a timer, labeled age, not a new state.

Accept is one tap today and has no confirm. Target: one tap is fine if undo exists for a few seconds or the row is unambiguous (order id + item count + total). Mis-tap on a shared device is the risk. Confirm if the row does not show item count.

Detail is a push. Not a home.
