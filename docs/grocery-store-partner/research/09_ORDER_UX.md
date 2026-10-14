# 09 — Order UX

**Status:** Partial

Shipped on detail: Accept, Start picking, Mark packed (short-stock confirm), Replace, Decline, Open dispatch when `PACKED`. Web orders tab has Start picking and Mark packed too.

## Current

Home: unaccepted first, max 5, then "view all". Orders tab: urgency sort (`sortOrdersForOps`), status chips, search by id or userId, FlatList. Detail: items, timeline, decline, return complete for admin/support.

Accept: `transitionOrderStatus(id, 'STORE_ACCEPTED')`. One tap. No confirm. Correct for speed if mis-tap cost is a cancel. Mis-tap recovery is decline/cancel, which is destructive. P1: undo window or confirm only when order has many lines — not approved; needs a decision.

Decline: `cancelOrder` reason "Declined by store". Client allows through `PACKED`. No reason picker. P2.

Identity: 8-char id. P3 collision. Show full id on detail already via timeline; list can keep short id plus relative time.

## Task benchmark (Faltu only)

| Task | Taps | Screens | Typing | Decisions | Error risk | ≤3? |
|---|---|---|---|---|---|---|
| Accept | 1 | 1 (Home) | 0 | 1 | mis-tap accepts | yes |
| Decline | 2+ (open detail, decline) | 2 | 0 | 1 | cancels paid order | yes if confirm added — **not in code** |
| Start pick | n/a this app | picker-mobile | | | | exception: other app |
| Find product | search + scroll | Stock | yes if search | which row | restock wrong SKU | no reliable count |
| Scan / shelf / qty confirm / substitute / pack / handover verify | not in this app | | | | | **exception: no data or other app** |
| Mark ready | picker `PACKED` | | | | | not here |
| Handover assign | More → Dispatch → action | 2–3 | 0 | which order | wrong rider | no, buried |

Competitor tap counts: unobserved. Not scored.
