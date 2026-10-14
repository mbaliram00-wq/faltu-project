# 14 — Role UX

**Status:** Partial

Jobs in the brief are not roles in this app.

| Brief role | In Faltu today | Home if we pretended | Verdict |
|---|---|---|---|
| Owner | `Store.partnerId` payout. No owner UI | — | do not invent |
| Store manager | partner JWT console | current Home | this app |
| Inventory manager | same JWT, Stock tab | — | same app, no split |
| Picker | picker-mobile | queue | other app |
| Packer | picker-mobile `role===packer` | seal | other app |
| Store staff | no | — | do not invent |

Hiding menus is all a fake role model could do. Brief says do not merely hide menus. Correct move: **do not add those roles** until auth has them.

Destructive actions today: decline/cancel, restock, auto-assign, sign-out. Return complete is admin/support only. Good. Auto-assign and restock lack confirm. P1.

RECOMMENDATION: one role for this app — store operator with the partner token. Floor roles stay in picker-mobile. Owner analytics stay out until there is an owner token.
