# Final inventory UX

**Status:** Partial
**Date:** 2026-10-07

## Questions the surface must answer

What do I have? What is low? What is missing? What should I replenish? Where is it?

Where: only if location exists. Else "location unknown". Low: available at or below a threshold the server sends. Do not hardcode 5 as truth. Today's `LOW_STOCK_QTY = 5` is a client guess.

## Counts

Two modes, from public retail docs (FACT):

- Cycle / partial count. Uncounted items stay unchanged. Square Retail documents this (help 8249, fetched 2026-10-07). This is the default.
- Full count. Square documents that uncounted stock becomes zero after approval. Lightspeed documents a Missed list you can zero, and reconcile is irreversible. **Do not ship full-count zero.** Too dangerous for 5,000–10,000 SKUs on a bad network.

Shopify POS Pro: counters submit a count; they do not edit inventory directly; admin reviews (FACT, planning-an-inventory-count). Adopt that split. Counter submits. Another permission posts.

Exclude reserved and consumed from the count target. Lightspeed says do not count reserved special-order stock (FACT). Faltu reserved is `SOFT`+`HARD`. Do not let a count overwrite them.

Multi-device one in-progress count is documented by Square and Shopify. Useful. Not v1 if it needs conflict rules we have not specified. One counter per session until then.

## Adjust

Actor, reason, qty delta, audit. Shopify says every adjustment is recorded (FACT, inventory and locations). +10/+50 buttons are not this. They may remain in the old console until this surface ships. They are not the target.

Reasons: receive, damage, expiry, correction, transfer out. Damage and expiry are stock events, not fake locations. Backend requirement.

## Mismatch

On-hand ≠ system available, outside reserved. Show it. Do not auto-fix.

## Scale

Server query. Page. Never download the catalog to filter low stock on device. Current partner stock search (`q`, limit 40) is the right shape. Keep that constraint on every inventory list.
