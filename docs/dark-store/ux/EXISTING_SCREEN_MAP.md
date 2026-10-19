# Existing screen map

**Status:** Partial
**Date:** 2026-10-07

No router. `tab` + `moreView` + selected order.

| Screen | Entry | Primary action |
|---|---|---|
| Boot | token load | spinner |
| Sign-in | no token | paste JWT |
| Home | tab dashboard | Accept on `PAYMENT_CONFIRMED` |
| Orders | tab orders | filter, open detail |
| Order detail | selected | accept, start pick, mark packed, decline, timeline |
| Stock | tab inventory | search `q` limit 40, +10/+50 |
| Earnings | tab statements | read-only |
| More | tab more | links |
| Dispatch | more | offer, assign, auto-assign |
| Supply | more | read-only on mobile |
| Alerts | more | mark read |
| Profile | more | theme, locale, sign out |

Picker-mobile, separate binary: Queue, Picking, Stock, Alerts, Profile.

Restaurant/kitchen screens: not in dark-store-web `main.ts`. Out of scope.
