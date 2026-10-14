# 22 — AI copilot

**Status:** Planned

FACT: partner-mobile has no assistant. Monolith AI routes (`/suggest`, voice, `/assistant/plan`) are buyer shopping, not store ops. Dark-store module recommends **sites**, role admin/ops, not in this app.

Boundaries:

| Kind | Allowed in this app now |
|---|---|
| Information | no copilot |
| Recommendation | no. Substitution score stays in picker, human confirms |
| Action | no AI action. Accept, cancel, restock, assign stay explicit buttons |

High-impact (cancel, restock, auto-assign, price, pause) require a human confirm even if a future copilot suggests them. Auto-approve substitution: forbidden (doc 12).

Voice commands: REJECT. Floor is noisy (brief). No evidence they work here. Buyer voice intent is a different product.

RECOMMENDATION: no copilot in Grocery Store Partner v1. Daily summary would be a second Home. Home already lists exceptions.
