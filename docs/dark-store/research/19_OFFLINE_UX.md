# 19 — Offline UX

**Status:** Planned

FACT: no NetInfo, no queue, no persisted orders. WS drop sets LiveDot to reconnecting. 60s poll and foreground resume call `load`. 401 clears token. Failed mutation toasts and does not retry.

Critical ops (accept, cancel, restock, assign) are online-only. That is acceptable if the UI says so. It does not, except the live dot.

RECOMMENDATION (not approved to build):

- Banner when fetch fails: "Showing nothing new. Actions disabled."
- Do not queue money or stock mutations. Duplicate accept/restock is worse than a blocked button.
- Idempotency keys do not exist on these client calls. Queue without them is a P0 bug.
- Stale: if last success > 60s and socket down, mark figures stale. Do not keep SLA timers running on a frozen list as if live.

Server failure: toast already. Add no second error framework.

This doc does not approve an offline mode. Offline resilience score stays 0 until a design with idempotency exists.
