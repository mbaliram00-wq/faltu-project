# 27 — UX risks (adversarial)

**Status:** Partial

Attack on the proposed architecture (keep manager console, no new floor OS).

| Attack | Result |
|---|---|
| 30 simultaneous orders | Home shows 5, rest behind a button. Orders FlatList may cope. Full refetch on each WS event will stall. **Fails scale.** Not fixed by a new visual home |
| 5–10k SKUs | Stock loads all products. **Fails.** Needs server search. Not a skin |
| New employee | Sign-in is "paste JWT". **Fails learnability.** Real login is a different project |
| Poor network | No offline, no stale banner. **Fails.** Doc 19 |
| Low-end Android | One big App component, full lists, no image pipeline. Probably ok until catalog images added. Do not add image-heavy catalog |
| Rider waiting | Packed orders not on Home as a primary list. Count exists. **Weak.** Copy change later, not a new state |
| Customer waiting | Accept is fast. Pick is another app the manager may not have open. **Handoff risk** |
| Barcode failure | No barcodes. N/A. Adding scan fails closed |
| Wrong shelf | No shelf. Guidance would be false |
| Wrong stock | +50 with no confirm. **Fails recovery** |
| Substitution | Not in this app. Good |
| Store overloaded | No pause control despite `isOpen`. **Gap.** Do not fake PAUSED |

2-second understand: Home action list, yes, if store name is visible. Today id prefix fails "which store".

One-handed: Accept is one tap. Dispatch is not.

New employee: no. JWT paste is an internal tool.

Recover: toast only. Cancel is hard to undo (refund path is another status).

Primary actions: Accept is obvious. Restock +50 is obvious and dangerous.

Unnecessary taps: Dispatch buried. That is the one nav smell. Not enough to justify a new IA while pick lives elsewhere.

Scale: no.

Offline: no.

**Reject** any architecture that adds scan, shelf, five roles, or AI actions on this codebase. The conservative architecture also fails scale and auth. Both are reasons to stop, not to polish.
