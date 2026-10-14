# 03 — Benchmark matrix

**Status:** Partial
**Date:** 2026-10-07

Scores are 0–5. **U** = unobserved. Inventing a score is forbidden.

| Axis | Faltu partner | Instacart | Swiggy IM | Blinkit | Zepto | Shopify | Square | Lightspeed |
|---|---|---|---|---|---|---|---|---|
| operational clarity | 3 | U | U | U | U | U | U | U |
| speed (accept) | 4 | U | U | U | U | U | U | U |
| cognitive load | 3 | U | U | U | U | U | U | U |
| discoverability | 2 | U | U | U | U | U | U | U |
| task efficiency | 2 | U | U | U | U | U | U | U |
| error recovery | 2 | U | U | U | U | U | U | U |
| accessibility | 2 | U | U | U | U | U | U | U |
| scalability | 1 | U | U | U | U | U | U | U |
| mobile ergonomics | 3 | U | U | U | U | U | U | U |
| role suitability | 1 | U | U | U | U | U | U | U |
| offline resilience | 0 | U | U | U | U | U | U | U |

Faltu scores are from code, not a timed floor study.

- Clarity 3: Home leads with "Action needed". Status labels exist. Store shown as id prefix.
- Speed 4: Accept is one tap. Decline, pick, pack, handover are not.
- Discoverability 2: Dispatch, supply, alerts under More. Pick app is a different install.
- Task efficiency 2: stock is +10/+50. No count. No scan.
- Error recovery 2: toast + friendlyError. No retry queue. Stale version is a string.
- A11y 2: labels on primary controls. No scale/contrast audit.
- Scalability 1: full refetch, unbounded order list, no virtualization strategy for 10k SKUs beyond FlatList.
- Ergonomics 3: bottom tabs, compact buttons, one-thumb accept. Detail is a long scroll.
- Role suitability 1: one JWT, one nav.
- Offline 0: no offline path.

## BEST / WEAKEST / ADOPT / ADAPT / REJECT

BEST PATTERN (observed): Faltu's own rule in picker — never claim pick progress, barcode, or customer substitute preference the server does not send.

WEAKEST PATTERN (observed): partner stock controls (+10/+50) and buried dispatch. Competitor "weakest" not scored.

ADOPT: nothing from unobserved apps.

ADAPT: Shopify location idea → show store **name** on every screen. Already have `getStore`.

REJECT:
- Copying Instacart/Blinkit/Zepto layouts.
- Adding scan, shelf map, batch pick, or AI auto-sub until data exists.
- Role-adaptive nav with five jobs that the auth model does not have.
- New order states (`RIDER_ARRIVING`) that the state machine does not have.
