# 14 — Information architecture

**Status:** Partial
**Date:** 2026-10-07
**Claim:** provisional. Not world-class.

| Model | Speed | Discoverability | Load | Scale | Role fit | Multi-store | Result |
|---|---|---|---|---|---|---|---|
| A Home/Orders/Inventory/Store/More | Manager ok, picker poor | 3 | One chrome | 3 | 1 | 2 | Loses. Picker hunts. Earnings-shaped More leaks money |
| B Tasks/Orders/Inventory/Store/More | Floor ok | 2 | One chrome | 3 | 2 | 1 | Loses. Owner and intake fall out |
| C Home/Orders/Products/Inventory/More | Poor | 2 | Catalog competes | 1 at 10k | 1 | 2 | Loses. Products are not home |
| D Role-adaptive, session-stable | Floor and manager both | 4 if queue is the home | Low if tabs ≤3 | 4 if lists are paged | 4 | 4 with store chip | **Selected provisional** |

D loses if tabs morph on passcode change. That variant is rejected in 26. Selected D means: session picks a surface, chrome inside that surface does not change until the task ends.

Why not the brief's five-tab role sets: they are D with too many destinations. Scan is a mode on the line, not a tab. Handover is a CTA, not a tab. Analytics is not a tab.

Instacart/Blinkit layouts were not used. UNKNOWN.
