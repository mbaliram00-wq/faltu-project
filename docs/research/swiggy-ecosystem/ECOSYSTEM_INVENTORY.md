# Swiggy Ecosystem Inventory (Phase 1)

Verified via public sources only (Play Store listing webfetch + iTunes search API). No APKs or runtime yet. Evidence IDs are placeholders until REA analysis assigns real ones.

## Status legend
✅ Verified standalone app  🧪 Feature inside another app  🌐 Web property  📖 Publicly documented capability  ❓ Unverified  ⛔ Unreachable/not found

## A. Consumer apps and experiences
| Target | Platform / ID | Version | Reach | Status |
|---|---|---|---|---|
| Swiggy: Food Instamart Dineout (main consumer app) | Android `in.swiggy.android` | listing updated 2026-10-15 | 100M+ downloads, #4 top free food & drink, Editors' Choice | ✅ |
| Swiggy: Food Instamart Dineout (main consumer app) | iOS `bundl.swiggy` | 8.8.0 (2026-10-18) | 2.0M ratings, 4.44 | ✅ |
| Instamart: Groceries & more | Android `in.swiggy.android.instamart` | — | 50M+ | ✅ |
| Instamart: Groceries & more | iOS `bundl.instamart` (seller: Swiggy Instamart Pvt Ltd) | 8.7.5 | 259K ratings, 4.57 | ✅ |
| toing - Food Delivery | Android `in.swiggy.android.toing` | — | 10M+ | ✅ |
| toing - Food Delivery | iOS `bundl.toing` | 7.4.0 (2026-10-06) | 79K ratings, 4.43 | ✅ |
| Dineout: Restaurant Offers | Android `com.dineout.book` | — | 4.7 rating | ✅ |
| Dineout (iOS) | — | — | Not found via iTunes search | ⛔ (Android-first) |
| CREW - Your Travel Concierge | Android `in.co.crew` | — | 4.1 rating | ✅ |
| CREW (iOS) | — | — | Not found via iTunes search | ⛔ (Android-first) |
| Swiggy web | `www.swiggy.com` | — | To be observed | 🌐 |
| Instamart web | `www.swiggy.com/instamart` (assumed) | — | To verify | 🌐 |
| Dineout web | `www.dineout.co.in` (assumed) | — | To verify | 🌐 |
| IRCTC train food ordering | Inside main app (listing-documented) | — | — | 🧪 |

## B. Merchant and supply-side apps
| Target | Platform / ID | Version | Reach | Status |
|---|---|---|---|---|
| Swiggy Partner App | Android `in.swiggy.partnerapp` | — | 3.2 rating | ✅ |
| Swiggy Owner (partner app) | iOS `bundl.swiggy.owner` | 9.6.0 | 1.9 rating, 1K reviews | ✅ |
| Partner web portal | URL unverified | — | To be discovered via browser | 🌐 |
| Instamart seller / brand tools | — | — | No public evidence | ❓ |
| Merchant analytics / complaints / finance | Inside partner apps (listing) | — | — | 🧪 |

## C. Delivery apps
| Target | Platform / ID | Version | Reach | Status |
|---|---|---|---|---|
| Swiggy Delivery Partner App | Android `in.swiggy.deliveryapp` | — | 10M+, 4.1 | ✅ |
| Choice Delivery Partner App | Android `in.swiggy.deliveryapp.choice` | — | 500K+, 3.8 | ✅ |
| Delivery partner apps (iOS) | — | — | Not found via iTunes search | ⛔ (Android-first) |
| Shared delivery capabilities | — | — | To infer from APKs | ❓ |

## D. Operational systems (internal — no public app observed)
Dark-store inventory/warehouse, picker/packer, dispatch, rider monitoring, customer support, payments/refunds/settlement, admin/fraud/quality/analytics, ads/promotions/loyalty ops. Classification: ❓ internal/inferred only. No public artifacts. `bytes.swiggy.com` unreachable this session (retry later).

## E. Platform and integration surfaces
| Surface | Status |
|---|---|
| Swiggy One membership & loyalty | 🧪 Inside main app (listing-documented: free delivery, no surge, extra discounts) |
| Public developer APIs | ❓ None found |
| Engineering publications | ⛔ `bytes.swiggy.com` timed out |
| IRCTC train delivery | 🧪 Inside main app (listing-documented) |

## Notes
- Main app listing advertises payments: VISA/MC credit & debit, net banking, Paytm, FreeCharge, MobiKwik, Sodexo meal cards, COD, LazyPay credit. (Observation from store description, not runtime.)
- Main app listing advertises 30+ cuisines, 30K+ Instamart SKUs, Dineout 40K+ restaurants / 40 cities, up to 50% flat dining discounts, Swiggy One extras.
- Partner app listing is minimal ("manage orders & business"); delivery apps advertise earnings up to ₹60K/mo flexible hours.
- Standalone Instamart seller entity on iOS = "Swiggy Instamart Private Limited" (distinct legal entity from main-app seller "BUNDL TECHNOLOGIES PRIVATE LIMITED"). Main app seller = Bundl Technologies; Instamart iOS seller = Swiggy Instamart Pvt Ltd.
- iOS "Swiggy Owner" appears to be the partner-facing iOS app (Android counterpart likely "Swiggy Partner App").

## Pending user actions (blocks deeper work)
- Install on the connected device: Swiggy, Swiggy Partner App, Swiggy Delivery Partner, Choice Delivery Partner, Instamart, Dineout, toing, CREW (optional). None currently installed (verified 2026-10-23).
- Device is connected (ZA22347M3M) but no Swiggy packages present yet.