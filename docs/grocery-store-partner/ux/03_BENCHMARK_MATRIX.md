# 03 — Benchmark matrix

**Status:** Partial
**Date:** 2026-10-07

0–5 only where observed. **U** = unobserved. Inventing a score is forbidden.

DoorDash, Instacart shopper steps, Blinkit, Zepto, Swiggy Instamart, BigBasket, Walmart associate, Amazon Fresh operator: all **U** on every axis.

| Axis | Faltu now | Shopify POS docs | Square docs | Lightspeed count docs |
|---|---|---|---|---|
| discoverability | 2 | U (admin IA not walked) | U | U |
| speed | 4 accept / 1 pick-truth | U | U | U |
| cognitive load | 3 | U | U | U |
| operational clarity | 3 | 4 on count vs post | 4 on full vs cycle | 3 on reserved exclusion |
| error recovery | 2 | U | 2 full-count zero is a trap | 2 reconcile irreversible |
| scalability | 1 | 3 session cap 1000 on quick count | 3 cycle count | U |
| accessibility | 2 | U | U | U |
| mobile ergonomics | 3 | U | U | U |
| role suitability | 1 | 4 roles exist in docs | 4 location-scoped staff | U |

Faltu scores are from code, not a timed floor study.

## BEST / WORST / ADOPT / ADAPT / REJECT

BEST PATTERN observed: count submit ≠ inventory post (Shopify). Cycle count does not zero omissions (Square). Reserved excluded (Lightspeed). Shared passcode rejected by Square's own docs.

WORST PATTERN observed: Faltu +10/+50 and unattributed JWT. Square full-count zero. Not "Blinkit is weak" — Blinkit was not seen.

ADOPT: nothing visual.

ADAPT: permission split, cycle count, GTIN lookup, store name always visible, adjustment audit.

REJECT: copying unobserved q-commerce UIs. Full-count zero. Shared passcode. Sales-first home. AI auto-sub. Restaurant screens. Local pick progress as server truth.
