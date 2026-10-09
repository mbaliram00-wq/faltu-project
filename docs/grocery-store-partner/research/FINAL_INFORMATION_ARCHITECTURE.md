# Final information architecture

**Status:** Partial
**Date:** 2026-10-07
**Claim level:** provisional. Judge verdict incorporated. Not world-class.

## Models compared

Scored only where evidence exists. U = no evidence. Scores are judgment on the constraint set, class INFERENCE, not competitor measurements.

| Model | Picker speed | Manager exceptions | Inventory accuracy | Owner | Shared device | Dual-role | Verdict |
|---|---|---|---|---|---|---|---|
| A Home / Orders / Inventory / Store / More | Poor. Hunt | OK | Buried | Weak | Earnings leak if tab is shared | OK, same chrome | Reject as the only IA |
| B Tasks / Orders / Inventory / Store / More | OK | Buried | Buried | Weak | One chrome | OK | Reject as the only IA |
| C Home / Orders / Products / Inventory / More | Poor | Weak | Catalog competes with count | Weak | 10k SKU home will not render | OK | Reject. Catalog is not home |
| D Role-adaptive tabs | Good if home is the task | Good | Good | Good | Nav rewrite on passcode. Mis-tap | Fails. Relearn mid-task | Reject as swapped tab bars |
| E Task-centric only | Good | Absent | Absent | Absent | Good | Drops manager work | Reject as the only IA |
| Split surfaces | Good | Good | Good | Good | Stable chrome per surface | Switch blocked mid-task | **Selected provisional** |

## Selected

**Split surfaces.** Floor, manager, inventory, owner. One install.

This is not Model A. This is not "manager console". This is not Model D's rewritten tabs.

Why: the product owner required different jobs and said not to assume one UI. The judge rejected one adaptive shell because a passcode that rebuilds nav fails the dual-role user and the new employee on a shared phone. Split surfaces is the resolution: different UI, stable chrome inside each, switch is a session change not a tab morph.

Instacart/Swiggy/Blinkit/Zepto layouts were not used. They are UNKNOWN.

## What each surface contains

Floor: assigned task → lines → confirm / unavailable / substitute → pack verify → release. No catalog. No earnings. No store switcher.

Manager: blocked orders, unaccepted orders, intake control, order detail. No line stepper.

Inventory: count sessions, adjustments, replenishment list, receive, catalog edit for identity/price/barcode. No live pick.

Owner: store list with late / not-accepting. Enter one store into manager or inventory. Not into an open pick that belongs to someone else.
