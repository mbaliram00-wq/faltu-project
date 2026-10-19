# Final order UX

**Status:** Partial
**Date:** 2026-10-07

## Who sees an order

| Actor | Sees | Action |
|---|---|---|
| Manager | Unaccepted and blocked | Accept. Decline = cancel, confirm first. Stop intake |
| Picker | The locked order only | Line actions. Not accept |
| Packer | Pack-ready only | Verify, release |
| Owner | Count of late orders per store | Enter store. Not line edit |

## Labels vs server states

Do not paint states the server will not enforce. Map:

| UX label | Server today | If missing |
|---|---|---|
| New | `PAYMENT_CONFIRMED` | — |
| Accepted | `STORE_ACCEPTED` | — |
| Picking | `PICKING` | — |
| Pack-ready | `PACKED` | — |
| Rider assigned | `ASSIGNED` | — |
| Handed over | `PICKED_UP` | — |
| Done | `DELIVERED` | — |
| Rider arriving | none | Do not show until a server field exists. Backend requirement, not a chip |
| Busy / Paused intake | `isOpen` is only on/off. `openNow` is hours | Do not show Busy/Paused until intake effect exists |

Timer: age vs `store.slaMinutes`. If SLA is absent, show age, not a fake threshold. Already the rule in dark-store-mobile. Keep it.

## Exception

An order is blocked when: no assignee, substitute waiting on confirm, line unavailable with no decision, version conflict. Manager home is this list. Floor does not browse it.

## Decline

One confirm. Reason code. Allowed only where the state machine allows cancel (through `PACKED`). After `ASSIGNED`, no store decline.

## 30 orders

Floor never lists 30. Assignment lock is required or two people pick one order. That lock is a backend requirement. Until it exists, the pick screen must not ship as if the lock exists.
