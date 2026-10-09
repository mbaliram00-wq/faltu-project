# 16 — State machines

**Status:** Partial
**Date:** 2026-10-07

Visual: text label + icon. Never color alone. Timer only where a server timestamp exists.

## Orders

| State | Text | Primary | Secondary | Timer | Recovery |
|---|---|---|---|---|---|
| NEW | New | Accept | Decline | age vs SLA if slaMinutes > 0 | reload on version conflict |
| ACCEPTED | Accepted | Assign | Decline if still allowed | age | reload |
| PICKING | Picking | Open line if assignee | — | age | lock lost → say so |
| PACKING | do not show until a server state exists | — | — | — | — |
| READY | Packed | Hand to dispatch | — | age | — |
| RIDER_ARRIVING | do not show | — | — | — | needs a field |
| HANDED_OVER | Picked up | none | — | — | — |
| COMPLETED | Delivered | none | — | — | — |

Notifications: new PAYMENT_CONFIRMED only. Do not notify on every poll.

## Inventory buckets

| Bucket | Rule | CTA |
|---|---|---|
| AVAILABLE | qty > threshold | none |
| LOW_STOCK | server threshold | count or replenish list |
| CRITICAL | server threshold, stricter | same, sorted first |
| OUT_OF_STOCK | available 0 | exception if an order needs it |
| RESERVED | SOFT+HARD | read-only |
| DAMAGED / EXPIRED | not a location | adjustment reason, after API |
| MISMATCH | counted ≠ expected | submit count, do not auto-fix |

If threshold is absent, do not invent critical. Show available number only.

## Store

| State | Now | Primary |
|---|---|---|
| OPEN | isOpen and openNow | Close |
| CLOSED | isOpen false, or hours closed — label which | Open, if permission and isOpen is the lever |
| BUSY / PAUSED | do not show | disabled until intake effect exists |
| OFFLINE | device, not a store enum | banner, mutations off |
| DEGRADED | do not show | no signal |

Recovery for accidental close: Open is the same control, confirm both ways.
