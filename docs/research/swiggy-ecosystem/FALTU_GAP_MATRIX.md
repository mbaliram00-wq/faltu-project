# Faltu Gap Matrix (Swiggy patterns vs Faltu actual)

Faltu status sourced from `docs/IMPLEMENTATION_STATUS.md` + `apps/backend/monolith/src/server.ts` mounts + module list (23 modules).

Scope note: Faltu implements only **restaurant food delivery** and **grocery/quick commerce**. Dine-in, table booking, train ordering, travel concierge, co-branded credit and other Swiggy businesses are research references only and are marked "Out of scope" below. They are not Faltu requirements.

| Swiggy capability | Faltu status | Gap | Priority |
|---|---|---|---|
| Food delivery end-to-end | ✅ live (order/pay/pick/dispatch/deliver) | parity on spine | — |
| Grocery quick commerce (Instamart) | ✅ live (dark-store Mode Q, inventory, soft holds) | parity on spine | — |
| Dineout dining deals/reservations | ❌ absent | No dining-out module, no reservation, no bill-pay deals | Out of scope (reference only) |
| IRCTC train food ordering | ❌ absent | No train/PNR/journey integration | Out of scope (reference only) |
| toing value tier | ❌ absent | No separate value-tier app/experience | Out of scope (reference only) |
| Multi-vertical single app (food+grocery+dining) | 🧪 partial (buyer-web + buyer-mobile) | Buyer surfaces exist; need vertical switching UX (food+grocery only) | Medium |
| Shoppable reels/content commerce | ❌ absent | No reels feed | Out of scope (reference only) |
| Scratch cards / gamification | ❌ absent | No scratch card module | Out of scope (reference only) |
| Swiggy Money wallet | ❌ absent | No wallet/ledger for buyer | Out of scope (reference only) |
| Orange card (co-branded credit) | ❌ absent | No co-branded card | Out of scope (reference only) |
| Alcohol handling in picking | ❌ absent | No age/alcohol flow | Out of scope (reference only) |
| Reels/media asset pipeline | ❌ absent | No media asset pipeline beyond images | Out of scope (reference only) |
| Dineout QR bill pay | ❌ absent | No QR bill-pay flow | Out of scope (reference only) |
| Swiggy One membership/loyalty | ❌ absent | No membership, free-delivery subscription, surge waiver | High |
| Referral program | ❌ absent | No referral module | Medium |
| HyperKYC partner onboarding | ❌ absent | Partner registration basic (`auth-partner.ts`); no KYC doc/face/NFC | High |
| Partner overlay order bubble | ❌ absent | No floating bubble service | Medium |
| Complaints polling service | ❌ absent | Support module exists (tickets) but no polling push to partner | Medium |
| Rider KnowSDK training | ❌ absent | No in-app training nuggets | Low |
| Smart push notifications (contextual) | 🧪 partial (FCM push + preference center) | Basic push live; contextual smart PN not | Low |
| Juspay payment gateway | 🧪 partial (Razorpay mock + real refunds) | Razorpay wired; Juspay not; payment webviews not | Medium |
| Voucher management | 🧪 partial (promos via config) | Basic promos; no voucher wallet | Medium |
| Account statement webview | ❌ absent | No statement export | Low |
| Multi-host API split | 🧪 monolith edge | Faltu is modular monolith (intentional, ADR-015) | — |
| Analytics pipeline | 🧪 partial (Redpanda + Flink SQL unrun) | Bus + Flink jobs declared but unverified | Medium |
| Dark store picker app | 🧪 partial (dark-store-web/mobile consoles) | Ops consoles exist; no dedicated picker mobile app | Medium |
| Store media per vertical | 🧪 partial (image service) | Basic image serving; no vertical media CDN | Low |
| Cart mutation transparency on store/branch switch | ❌ absent | No explicit handling; risk of silent item removal | High |
| Cancellation fee policy clarity | ❌ absent | No documented cancellation fee rules in checkout | High |
| Fraud tier-1/2/3 | ✅ live (rules + LLM advisory) | parity-ish | — |
| Dispatch rider scoring | ✅ live (7-factor RiderScore + Hungarian) | parity-ish | — |
| Substitution (grocery) | ✅ live (V2 rerank + dietary) | parity-ish | — |
| Returns partial-line | ✅ live | parity | — |
| Support case timeline | ✅ live | parity | — |
| Ops dashboard live push | ✅ live (ws-gateway role-scoped) | parity | — |
| Map-match daemon | ✅ live (Valhalla trace_route) | parity | — |
| AI assistant plan | ✅ live (LLM + fallback) | parity | — |

## Recommended priority (in-scope: food + grocery only)
1. Cart mutation transparency on store/branch switch (prevent silent item removal + extra charges).
2. Cancellation fee policy clarity in checkout (avoid 100%-fee surprises).
3. HyperKYC partner onboarding (supply-side bottleneck).
4. Voucher/wallet + account statement (retention/engagement).
5. Complaints polling service to partners (ops responsiveness).
6. Juspay payment gateway parity (payment reliability).
7. Swiggy One-style membership (retention) — only if business scope approved.