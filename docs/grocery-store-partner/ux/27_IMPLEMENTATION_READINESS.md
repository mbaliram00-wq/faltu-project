# 27 — Implementation readiness

**Status:** Historical
**Date:** 2026-10-07

**Superseded.** Read [../SPEC.md](../SPEC.md). This checklist is evidence, not the build order.

## Gate

| Item | True? |
|---|---|
| Existing app audited | yes — this folder + `apps/partner-mobile`, `apps/picker-mobile` |
| Parallel research completed | partial — public Shopify, Square, Lightspeed, Instacart index, GS1. Q-commerce operator apps not observed |
| Evidence normalized | yes, including UNKNOWN |
| Competitor matrix completed | **no** — most cells U. Scoring them would be fiction |
| Task benchmarking completed | **no** — Faltu only. Competitor taps UNKNOWN |
| User journeys completed | partial — friction from code, not a floor study |
| IA selected | provisional — D session-stable |
| Navigation selected | provisional |
| Role model selected | provisional |
| Order state machine | mapped. Brief labels without server states not adopted |
| Inventory state machine | partial — damaged/expired not stored |
| Store state machine | partial — no BUSY/PAUSED |
| Edge cases defined | yes, as behavior, not UI |
| Offline defined | yes |
| Accessibility defined | spec only. Not tested |
| Localization defined | spec only. Catalogs incomplete |
| AI defined | yes — none |
| Performance defined | yes — page, cap, no 10k mount, no mutation queue |
| Screen inventory approved | **no** |
| Screen contracts approved | **no** |
| Design system defined | requirements only |
| UX risks attacked | yes |
| Design decisions documented | yes, provisional |

## Screen inventory (not approved)

MUST HAVE once dependencies exist: attributed sign-in, floor line, missing, substitute confirm, pack verify, manager exceptions, intake open/close, cycle count, catalog search, owner store list, offline banner.

SHOULD HAVE: replenish list of low/out with no buy qty, receive, adjust with reason.

LATER: transfers, PO, finance, promotions, batch pick, voice, Maithili, Urdu RTL.

REJECT: restaurant/kitchen screens, AI auto-sub, full-count zero, shared passcode, Liquid Glass, sales-first home, local pick progress as truth, unobserved competitor clones, Busy/Paused chips with no intake effect.

## Backend

Missing APIs do not delete the UX. They block the screen. List: `docs/grocery-store-partner/research/BACKEND_REQUIREMENTS.md`.

Prior "manager console" lock is revoked. This file does not authorize code.
