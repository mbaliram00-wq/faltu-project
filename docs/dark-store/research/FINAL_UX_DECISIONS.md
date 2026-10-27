# Final UX decisions

**Status:** Partial
**Date:** 2026-10-07
**Claim level:** provisional. Not world-class. Not an implementation approval.

Judge verdict on the previous proposal (one binary, Model D swapped tabs): **REJECT**. Required changes are adopted below. Judge also said drop store-staff, purchase orders, transfers, and any substitute list. Product owner required those jobs and flows. Resolution: keep them off the floor path, as requirements with dependencies. Do not drop them because the judge wanted a smaller product. Do not build them on the pick screen.

| ID | Decision | Class |
|---|---|---|
| D1 | Not a manager-only console. Prior lock revoked | REQUIREMENT |
| D2 | Not Home/Orders/Stock/Earnings/More as the target IA | INFERENCE from job fit + judge |
| D3 | Split surfaces: floor, manager, inventory, owner. One install | INFERENCE. Judge + shared-device requirement |
| D4 | Role selects queue. Tabs do not rebuild mid-session | Judge requirement. Accepted |
| D5 | Switch revokes token. Blocked during open pick, pack, or count | Judge + Square shared-passcode FACT |
| D6 | No shared passcode | FACT (Square 5822) applied as requirement |
| D7 | No fake line progress, fake location, fake Busy/Paused, fake reorder qty | Reliability |
| D8 | No AI auto-sub. No model recommendation until preference and a confirm exist. Even then, confirm is mandatory | Judge. Accepted |
| D9 | No full count that zeros uncounted | FACT (Square 8249 danger) |
| D10 | Cycle count: counter submits, other permission posts. Reserved excluded | FACT pattern from Shopify + Lightspeed, adapted |
| D11 | Floor has no earnings, no catalog, no store switcher | Judge. Accepted |
| D12 | Staff is a permission, not a surface | UNKNOWN job. Do not invent a home |
| D13 | Single-order pick. Not batch/zone in this spec | UNKNOWN competitor floor. Do not copy. Efficiency on one locked order first |
| D14 | Busy/Paused only with server intake effect | Judge. Accepted |
| D15 | Competitor operator UI UNKNOWN is acceptable. Speculation is not | This brief |
| D16 | Current console stays until a named screen is approved against its contract | Gate |

## Home

Per FINAL_HOME_UX.md. Exception queue for manager. Task for picker. Not sales-first. Not AI-first.

## Accessibility and locale

Not audited on device. Spec: 44dp, text+icon, TalkBack on primary controls, en/hi/bho catalogs before those strings ship. Contrast not measured. Do not claim WCAG.

## What the judge got wrong relative to the brief

"Product is only the bag." The brief says the product is the store operating ecosystem. Owner, inventory, replenishment, catalog stay in the model, off the pick path. That is the change, not a return to the manager console.
