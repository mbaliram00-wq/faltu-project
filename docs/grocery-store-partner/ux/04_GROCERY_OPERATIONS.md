# 04 — Grocery operations

**Status:** Partial
**Date:** 2026-10-07

Product: grocery store, quick-commerce dark store, grocery retail ops. Not a restaurant.

## Task benchmark — Faltu today

Competitors: UNKNOWN. No tap counts invented.

| Task | Taps | Screens | Typing | Decisions | Time | Failure | ≤3? |
|---|---|---|---|---|---|---|---|
| Accept | 1 | 1 Home | 0 | 1 | seconds | no confirm | yes. Risk: mis-tap |
| Start pick (partner detail) | 2 + alert | 2 | 0 | 1 | seconds | does not walk or scan | yes, and it is the wrong task |
| Find product | search + scroll | 1 Stock | query | 1 | grows with list | 40-row page, no location | no at 10k if search misses |
| Scan | — | — | — | — | — | no barcode field | impossible |
| Change qty on pick | picker +/- | picker | 0 | 1 | seconds | device-local | yes, untrusted |
| Mark unavailable | not a server line event | — | — | — | — | reservation may stay | not truthful |
| Substitute | picker sheet | 1 | 0 | 1+ | unknown | no customer preference on read | extra confirm required |
| Pack | partner alert or picker | 1–2 | 0 | 1 | seconds | no bag verify | yes, weak |
| Verify | — | — | — | — | — | no server line state on read | blocked |
| Mark ready | mark packed | 1 | 0 | 1 | seconds | skips verify | should not be ≤3 until verify exists |
| Handover | dispatch in More | 2+ | 0 | 1 | seconds | rider scan not here | buried |
| Adjust stock | +10 or +50 | 1 | 0 | 1 | seconds | wrong delta, no reason | yes, reject the task shape |
| Scan stock | — | — | — | — | — | no GTIN | blocked |
| Receive / transfer / add product / edit price | — | — | — | — | — | no UI, no fields | blocked |
| Replenish | — | — | — | — | — | no velocity | blocked |
| Pause / reopen | — | — | — | — | — | only isOpen, no control found on mobile | blocked |
| Low stock | Home count | 1 | 0 | 0 | seconds | threshold hardcoded 5 | yes for "see", no for "fix" |
| Payout | Earnings tab | 1 | 0 | 0 | seconds | often empty | n/a |
| Performance | Home counts | 1 | 0 | 0 | seconds | orders + revenue only | do not add charts |
| Exception | hunt detail | 2+ | 0 | many | slow | no blocked queue | no |

≤3 is the target for accept, confirm line, missing, pack-ready **after** line state and lock exist. Scan-fail and substitute need a confirm on purpose. That extra step is the error brake, not waste.

## Journeys (friction)

Manager: open app → paste token → home counts → accept. Friction: no pause, exceptions not a queue, pick starts here by mistake.
Picker: other app, local progress, no shelf. Friction: walk with no location. P0.
Packer: same app as picker, pack without server line truth. Friction: cannot verify. P0.
Inventory: +10/+50. Friction: cannot count. P0.
Owner: no store list. Friction: cannot answer which store. P0.
