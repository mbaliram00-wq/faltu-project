# 08 — Handover UX

**Status:** Partial

FACT: after `PACKED`, partner can `assignDispatch`, `createDispatchOffers`, or `autoAssignDispatch`. Queue and rider loads are under More → Dispatch. Web is the same tools, not buried.

No rider-arrival state. No OTP/handover code in this console. State machine: `PACKED` → `ASSIGNED` → `PICKED_UP` → `IN_TRANSIT`. Rider arrival is not a status.

RECOMMENDATION: handover UX in this app = "packed and not assigned" as a visible exception on Home, not a new state. One tap to offer/assign, with confirm if auto-assign touches many orders (web already confirms accept-all; auto-assign on mobile does not confirm). P1: confirm auto-assign.

Do not invent `RIDER_ARRIVING`.
