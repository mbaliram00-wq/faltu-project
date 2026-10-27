# 23 — Analytics UX

**Status:** Partial

FACT: Home KPIs from `summarizeOrders`: today orders, today revenue (paisa), to-accept, preparing, to-dispatch, low/out counts. Revenue excludes CANCELLED, REFUNDED, REJECTED. Avg order exists in the summary type; mobile Home shows a subset.

Not computed: fill rate, substitution rate, pick time, pack time, wastage, expiry loss, stock cover, lost sales, top sellers, slow movers. No timestamps for pick duration on the partner payload used here (`prepStartedAt` is mentioned for kitchen, not this console).

RECOMMENDATION: actionable set for this console, in order:

1. Unaccepted count + oldest age (have).
2. Packed and not assigned (have as readyToDispatch, buried).
3. Out of stock count (have).
4. Do not add charts.

Owner "how is the store performing?" is not answerable beyond today revenue/orders. Say that. Do not draw a fake fill-rate.

Priority: exceptions over charts. Already the Home order. Keep it.
