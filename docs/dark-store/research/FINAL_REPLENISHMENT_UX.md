# Final replenishment UX

**Status:** Partial
**Date:** 2026-10-07

## What is manual, recommended, automatic

| Action | Mode | Why |
|---|---|---|
| See low / out | Show | Data can exist from available qty |
| Suggest reorder qty | Recommend only | Needs velocity and lead time. Those fields do not exist. Suggestion without them is a guess. Do not show a number you cannot source |
| Create purchase order | Manual, inventory surface | Shopify documents PO → transfer → receive (FACT). Flow is required. Auto-send to a supplier is not |
| Receive | Manual, scan or typed qty | Shopify POS receive is scan or count, needs inventory permission and internet (FACT) |
| Transfer between stores | Manual, owner or inventory | Not on the floor path. Shopify: admin creates, POS fulfills. Split is the pattern to adapt |
| Auto-buy | Do not build | No supplier integration observed in Faltu. High-impact money movement |

## Home placement

Replenish is a list on the inventory surface, behind open counts. A count in progress outranks a suggestion.

## Receive

Expected qty vs received qty. Short receipt is an explicit confirm, not a silent write. Audit event. Then available increases by the posted qty only.

## Unknown

Blinkit/Zepto replenishment apps: UNKNOWN. Do not copy.
