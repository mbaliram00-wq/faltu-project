# 15 — Navigation

**Status:** Partial
**Date:** 2026-10-07

Role selects the surface. It does not rebuild tabs mid-task.

| Surface | Destinations | Not tabs |
|---|---|---|
| Floor picker | Task | Scan, missing, substitute, back |
| Floor packer | Ready queue | Verify is the task |
| Manager | Exceptions, Store | Order detail is a push. Inventory is a push from a stock exception, not a third home |
| Inventory | Counts, Catalog | Receive and replenish are pushes from counts/home empty |
| Owner | Stores | Enter store |

Header: person, store. Chip is a label while a task or count is open.

Session switch: attributed PIN, revoke token, block if lock held.

Current tabs (Home, Orders, Stock, Earnings, More) are the live app. Not the target. Do not change them in this phase.

Earnings: not on the floor device. Owner finance is LATER.

Deep link to picker-mobile: not the target architecture.
