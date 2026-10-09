# 04 — Grocery operations

**Status:** Partial

CLASS: FACT unless marked.

Faltu grocery path today:

1. Buyer pays → `PAYMENT_CONFIRMED`.
2. Partner accepts → `STORE_ACCEPTED` (this app).
3. Picker starts → `PICKING`, packs → `PACKED` (**picker-mobile**, not partner).
4. Partner or dispatch assigns rider → `ASSIGNED` and onward (partner dispatch tools).
5. Delivery states are rider-owned. Partner can cancel only while status is in `DECLINABLE_STATUSES` (through `PACKED`). Server must still allow the transition; client list is not the state machine.

Store promise: city `slaMinutes` (defaults 10 / 12 in config). Partner UI fallback **30** if `store.slaMinutes` missing. That is the wrong clock for a 10-minute product. P1.

What this console is good at: seeing unaccepted orders and accepting them.
What it is not: a dark-store operating system. Pick, pack, bin, receive, cycle count, price, catalog edit, pause are absent or live elsewhere.

RECOMMENDATION: define Grocery Store Partner as the **store-manager console** unless a separate decision moves pick/pack here. Floor speed stays in picker-mobile. Splitting one job across two apps without a handoff is the current operational bug, not missing charts.

INFERENCE (low): a manager during rush needs exceptions (unaccepted, SLA breach, out of stock, rider unassigned on `PACKED`), not revenue. Home already starts with action-needed. Keep that. Do not add a sales-first home.
