# 08 — Inventory UX

**Status:** Partial
**Date:** 2026-10-07

Must answer: what do I have, what is running out, what is missing, what to replenish, where it is.

Where: only with a location field. Else "location unknown".
Running out: server threshold. Not a hardcoded 5.
Missing: mismatch or count variance. Not a guess.
Replenish: low/out list can ship from available. A buy qty cannot, until velocity and lead time exist.
Have: available, reserved (SOFT+HARD), consumed. Reserved is visible, not editable in a count.

Counts: cycle only. Uncounted unchanged. Counter submits, other permission posts (Shopify POS Pro pattern — FACT). Exclude reserved (Lightspeed — FACT). Never full-count zero (Square documents that outcome — FACT, reject it).

Adjust: actor, reason, delta. +10/+50 is not this.

Damage and expiry are reasons on an adjustment, not locations.

Lists: server `q`, page size. Never mount 10k rows. FlatList/FlashList is an implementation note for later. Not a reason to load the catalog.
