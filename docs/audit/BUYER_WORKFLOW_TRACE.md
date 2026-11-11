# Buyer Workflow Trace (Phase 1)

**Head audited:** `a689f6a2`. **Read-only.** Backend path: monolith mounts → module routes → Prisma/Redis.

**Status: Implemented**

Legend: ✅ verified correct end-to-end · ⚠ works but weak/limited · ❌ defect (tracked as F# in `PHASE1_APPLICATION_FINDINGS.md`)

| # | Stage | Client (web) | Client (mobile) | Backend route (S) | Durable store | Verdict |
|---|---|---|---|---|---|---|
| 0 | Startup | `App.tsx` lazy routes; `Bootstrap` dynamically imports `main.ts` → `enableReactShell()` + `init()`; ducks into skeleton until ready (`Bootstrap.tsx:21-37`) | `index.js` registerRootComponent; providers wired in `RootNavigator` (132 L, 5 tab stacks, 24 screens `stacks.tsx`) | — | — | ✅ |
| 1 | Auth | cookie session primary; dev Bearer fallback; token **not** persisted to localStorage (main.ts:3660 comment); logout clears+POST `/auth/logout` (431-451) | `SecureAuthProvider` (expo-secure-store) + `useAuth` + biometric gate at checkout (`biometric.ts`, tests) | `/auth/otp/send`,`/verify`,`/auth/dev-login` (non-prod), `/auth/logout` | Session + SessionFamily | ✅ |
| 1b | Session restore | — | token read at request-time by shared singleton client (`apiClient.ts:17-28`); `onUnauthorized` hook | `/auth/refresh` exists | — | ⚠ web drops refresh token (F2) |
| 2 | Address | AddressBook page + save/remove; delivery pin (lat/lng) drives serviceability | AddressPicker stack screen; `LocationContext` | config serviceability per-store geo | Address rows | ✅ |
| 3 | Discovery | HomePage serviceMode grocery/restaurants; sponsored scoring | Home context + hero/categories | catalog + ads rank | Catalog/Redis | ✅ |
| 4 | Search | `searchProducts` + intent parse + store hits | SearchContext (+ concurrency test), recentSearches | `/catalog/search` (+Typesense flag) | — | ✅ |
| 5 | Store/product detail | StoreDetailPage w/ menu cards | StoreDetail/RestaurantDetail/ProductDetail | `/catalog/...` | — | ✅ |
| 6 | Cart ops | add/remove/qty; server cart persisted client-side; optimistic rollback on error (main.ts:1143-1171) | `CartProvider` 522 L w/ conflict hook (`useCartConflict`), queue `cartQueue.ts` | `/cart` endpoints (Redis `faltu:cart:*`) | Redis cart | ✅ |
| 7 | Stock check / trim | Stage-26: trim only on explicit buyer re-tap; message after trim (`1233-1249`) | `checkoutGate` util blocks on GPS/pin/serviceability | `/cart/stock`, `/cart/trim-stock` | StockSlot | ✅ |
| 8 | Quote | `quoteCartCheckout` cached by fingerprint {store, items, options}, expiry-checked; two-tap first-review pattern (`1176-1260`, `2716-2850` "Server verified") | `CheckoutScreen` fetches + expiry countdown (190-202) | `POST /cart/quote` buyer-bound 120 s (openapi 7588+) | KV quote | ✅ |
| 9 | Checkout | single-flight guard; quote id mandatory; 409 copy for CHECKOUT_QUOTE_CHANGED/EXPIRED (`1218-1312`) | runCheckoutCart: quoteId required, abort checks, server-total assert (`domain/checkout.ts:73-98`) | `POST /cart/checkout` — SETNX single-use marker, owner check, revalidate pricing (`cart/src/routes.ts:507-616`) | Order row + events | ❌ payment method ignored by web (F1); ✅ mobile |
| 10 | Payment | PREPAID = create then confirm (dev mock seam) idempotency `checkout_{orderId}` (1283) | COD → order confirmed server-side; PSP → native Razorpay; mock → confirm; amount-match asserts (`checkout.ts:100-145`) | `POST /payments/checkout` requires amount==order total (`service.ts:144-155`), Idempotency-Key replay (routes 49-65); confirm disabled when real PSP (`disableClientConfirm`) | Payment rows | ⚠ web has no real-PSP seam; mock-confirm fine for dev |
| 11 | Order creation | `POST /orders` idempotent (kv), Order.version CAS on transitions | same client | `/orders` (order module) | Prisma Order | ✅ |
| 12 | Tracking | live: WS own-channel + catch-tagged refresh (6198); tracking timeline page | OrderTracking + RiderMap; timeline view component | `/orders/:id/events`, ws-gateway (`?token=` JWT) | order events | ✅ |
| 13 | Cancel | CHANGED_MIND cancel via store handler (5457-5465) | cancel via OrderDetail | `/orders/:id/cancel` buyer-owned | history | ✅ |
| 14 | Return/refund | `requestReturn(reasonCode)` | ReturnsScreen | `/returns` partial-line refunds (ADR-045) | Refund ledger | ✅ (buyer list UI absent — F3) |
| 15 | Support | `openSupportCase(orderId,msg)` | HelpScreen | `/support` cases + intent classifier | Case+messages | ✅ |
| 16 | Offline/errors | `retry.ts`, `errors.ts` friendly copy; toast + status | `NetworkBanner`, `retryingFetch`, `normalizeError` | — | — | ✅ |
| 17 | Tests | boot smoke + ~13 lib suites | colocated suites + separate tsx run (`pnpm verify`) | `pnpm test` floor 15% web | coverage gate | ⚠ local-only while CI down (#54) |

**Duplicate checkout prevention chain (verified end-to-end):** single-flight guard (web) → quote 120 s single-use marker w/ owner binding → order create idempotency → payment checkout Idempotency-Key + amount clamp → status PATCH REPLAY guard + DELIVERED proof fence. No client-only trust anywhere in the chain.

**Known gaps:** F1 (web COD), F2 (web refresh), F3 (refund list), real-PSP web seam (Phase 2), no device runs (Phase 6), CI-dead testing (Phase 7).
