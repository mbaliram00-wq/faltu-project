# API Contract Matrix — Faltu Monolith

**Last Updated:** 2026-12-30
**Status:** Partial — evolving route inventory; verify against mounted handlers and OpenAPI.
**Human reference:** [API.md](./API.md)
**Machine contract:** [openapi.yml](./openapi.yml)
**Standard:** [standards/api-documentation.md](./standards/api-documentation.md)

This matrix is the route inventory for the current Faltu modular monolith, not a promise that every internal or prototype route is public. Use the method, mount path, source, authentication rule and OpenAPI operation listed for each row. If a handler, validator, this matrix and OpenAPI disagree, inspect `apps/backend/monolith/src/server.ts` and the corresponding `packages/modules/*/src/routes.ts`, resolve the discrepancy, and keep all contract artifacts synchronized.

Older Stage 1 / multi-service architecture prose is historical and must not be used to conclude that catalog, cart, dispatch, search, or other domain routers are absent. Prototype and roadmap routes remain outside the public contract unless they are intentionally mounted and documented. Faltu product scope remains restaurant food delivery and grocery / quick commerce; see [ARCHITECTURE.md](./ARCHITECTURE.md) and [ROADMAP.md](./ROADMAP.md) for extraction proposals, not live endpoint guarantees.

---

## Legend

| Column | Meaning |
| --- | --- |
| **ID** | Stable route identifier (metrics / logs / docs) |
| **Method** | HTTP method |
| **Route** | Full path as mounted on the monolith (`:3000`) |
| **Source** | Primary implementation file |
| **Auth** | Authentication / authorization rule |
| **OpenAPI** | `operationId` in `docs/openapi.yml` |
| **Behaviors** | What the handler does |

| Symbol | Meaning |
| --- | --- |
| 🔑 | Partial or full idempotency (see Behaviors) |
| — | Not applicable |

---

## Process mounts

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `health` | GET | `/health` | `apps/backend/monolith/src/server.ts` | None | `healthCheck` | Prisma `SELECT 1` + Redis `PING`; `200 ok` or `503 degraded` |
| `healthz` | GET | `/healthz` | `apps/backend/monolith/src/server.ts` | None | `healthzCheck` | Liveness — `200 ok` if process alive; no dependency check |
| `readyz` | GET | `/readyz` | `apps/backend/monolith/src/server.ts` | None | `readyzCheck` | Readiness — same Prisma + Redis gate as `/health`; `503 degraded` on failure |
| `metrics` | GET | `/metrics` | `apps/backend/monolith/src/server.ts` | None | `scrapeMetrics` | Prometheus text format (0.0.4); in-memory counters/histograms + scrape-time gauges (stuck orders) |
| `analytics-ingest` | POST | `/analytics/events` | `apps/backend/monolith/src/server.ts` | Bearer — any authenticated user (global rate limit) | `ingestAnalyticsEvents` | @faltu/analytics SDK batch ingest; schema-validate + PII scrub + flat-prop strip (`validateEventBatch`), accepted events mirrored to `faltu.analytics` bus topic; 202 `{accepted, rejected}` |
| `me` | GET | `/me` | `apps/backend/monolith/src/server.ts` | JWT | `getMe` | Current principal + profile fields `{ name?, phone?, email? }` (best-effort) |
| `me-update` | PATCH | `/me` | `apps/backend/monolith/src/server.ts` | JWT | `updateMe` | Update own `{ name?, email? }` — validation on server; phone immutable |
| `openapi-json` | GET | `/openapi.json` | `apps/backend/monolith/src/server.ts` | None | `getOpenApiJson` | Serves `docs/openapi.json` |
| `openapi-yaml` | GET | `/openapi.yaml` | `apps/backend/monolith/src/server.ts` | None | `getOpenApiYaml` | Serves `docs/openapi.yml` |

---

## Domain: Auth & Identity

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `auth-register` | POST | `/auth/register` | `apps/backend/monolith/src/server.ts` | None (IP rate limit) | `registerAccount` | Create buyer from `{ email?, phone? }`; 409 `ALREADY_REGISTERED`; passkey enrollment starts here |
| `auth-otp-send` | POST | `/auth/otp/send` | `apps/backend/monolith/src/server.ts` | None (IP + phone rate limit) | `sendOtp` | Send OTP; code hashed in Redis (5min TTL); 5/phone/hour; server-driven policy `{ otpLength, expiresIn, resendAfter, remainingAttempts }`; `role=partner` → 404 `PARTNER_NOT_REGISTERED` when the phone has no restaurant |
| `auth-otp-verify` | POST | `/auth/otp/verify` | `apps/backend/monolith/src/server.ts` | None (IP + phone rate limit) | `verifyOtp` | Verify OTP, find/create buyer only when the accepted role is buyer, issue JWT from the database role; 401/403/429; `role=partner` → staged registration / outlet / partner sign-in (`outlets`); `acceptRoles` constrains, never grants; storeId from Staff |
| `auth-partner-register` | POST | `/auth/partner/register` | `apps/backend/monolith/src/server.ts` | None (IP + phone rate limit) | `registerPartner` | Partner onboarding: stages `{ name, phone, restaurantName, location?, cuisine? }` for 15min and sends the OTP; the account + first restaurant are created on verify (closed, unapproved); 409 `ALREADY_REGISTERED` for a non-partner phone |
| `auth-refresh` | POST | `/auth/refresh` | `apps/backend/monolith/src/server.ts` | None (IP rate limit) | `refreshSession` | Exchange the single-use 7-day refresh token (JSON or HttpOnly cookie) for a new access token; same session id, so logout revokes it |
| `auth-logout` | POST | `/auth/logout` | `apps/backend/monolith/src/server.ts` | None (IP rate limit) | `logout` | Revokes the session id server-side (deny-list), drops the presented refresh token, clears session+csrf cookies |
| `auth-dev-login` | POST | `/auth/dev-login` | `apps/backend/monolith/src/server.ts` | None (IP rate limit) | `devLogin` | JWT mint for any userId; 404 dead in production or without `AUTH_DEV_LOGIN=1` (audit H1); sets session+csrf cookies |
| `auth-me` | GET | `/auth/me` | `apps/backend/monolith/src/server.ts` | JWT or cookie | `getAuthMe` | ADR-024 principal `{ sub, role, restricted? }` |
| `auth-me-delete` | DELETE | `/auth/me` | `apps/backend/monolith/src/server.ts` | JWT or cookie (+CSRF for cookie) | `deleteAuthMe` | Play/DPDP buyer self-deletion; contact data anonymized, orders/payments retained; `deleteBuyerAccount`; then refresh rejects `deletedAt` |
| `policy-decide` | GET | `/policy/decide` | `apps/backend/monolith/src/server.ts` | admin | `policyDecide` | ROADMAP 150 enforcer probe: `?resource=&action=&role?` → `{ decision }` |
| `ops-metrics` | GET | `/ops/metrics` | `apps/backend/monolith/src/server.ts` + `ops-dashboard.ts` | admin | `getOpsMetrics` | Dashboard snapshot: active orders by status, order velocity (5-min rolling), fleet idle/pool/surge, top 3 surge zones, 5-minute error ring |
| `ops-alerts` | GET | `/ops/alerts` | `apps/backend/monolith/src/server.ts` + `ops-dashboard.ts` | admin | `getOpsAlerts` | SLA breach list — open actives stuck > 45 min, worst first, cap 100 |

---

## Domain: Images

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `image-product` | GET | `/images/:productId` | `apps/backend/monolith/src/server.ts` | None | `getProductImage` | Deterministic placeholder SVG; ETag + cache 86400; uuid ids fall through to byte serving |
| `image-meta` | GET | `/images/meta/:productId` | `packages/modules/images/src/routes.ts` | None | `getImageMeta` | Uploaded-image record or 404 |
| `image-upload` | POST | `/images/upload` | `packages/modules/images/src/routes.ts` | admin/ops | `uploadImage` | canonical base64 JPEG/PNG/WebP only; byte signature must match optional `contentType`; ≤5MB; SVG/documents/unknown binary rejected; sharp WebP encode when installed |
| `image-get` | GET | `/images/:id` | `packages/modules/images/src/routes.ts` | None | `getImageById` | Serve only signature-verified JPEG/PNG/WebP; MIME derived from bytes; private/legacy proof and missing-metadata records return 404; `nosniff`; deterministic backend SVG placeholder fallback |

---

## Domain: Orders (`@faltu/modules/order`)

Mount prefix: `/orders`

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `order-create` | POST | `/orders` | `packages/modules/order/src/routes.ts` + `apps/backend/monolith/src/direct-order-pricing.ts` | buyer/admin; `buyerId` = authenticated `sub` | `createOrder` | Production: complete delivery pin and `Idempotency-Key` required (400 `PIN_REQUIRED` / `IDEMPOTENCY_KEY_REQUIRED`); missing injected city/serviceability/pricing dependency fails closed (`DIRECT_ORDER_PRICING_UNAVAILABLE`). Server resolves store-city, fee, free-delivery threshold and surge before any HARD reservation. Direct route hands the claimed key and payload hash into the atomic PostgreSQL Order INSERT + `OrderCreationIdempotency` link; a lost response can replay the existing buyer order. Stock still reserves in a separate transaction and needs operation-key recovery and orphan-hold reconciliation. PREPAID is forbidden in production while YouPI is sandbox only; COD remains available. Food add-ons are re-priced against active server menu entries; client price fields are ignored. |
| `order-list` | GET | `/orders` | `packages/modules/order/src/routes.ts` | JWT; role-scoped; `?status=` / Stage 52 `?limit=` | `listOrders` | Newest-first; cap 200. Partner: all owned outlets ("All Outlets"), narrowed by `?storeIds=` |
| `order-get` | GET | `/orders/:id` | `packages/modules/order/src/routes.ts` | JWT; owner or admin | `getOrder` | Full order + items; `404` if missing/unauthorized |
| `order-substitute` | POST | `/orders/:id/substitute` | `packages/modules/order/src/routes.ts` | assigned picker (same store) | `substituteOrderItem` | PICKING only; same category, ≤1.3× price; total unchanged; atomic grocery stock/item/event write; recorded replacement returns `409 CONFLICT` (`details.code=ALREADY_SUBSTITUTED`, `refreshRequired=true`, `sameTarget`); unknown results without authorized readback preserve error |
| `order-substitute-candidates` | GET | `/orders/:id/substitute-candidates` | `packages/modules/order/src/routes.ts` | picker | `suggestSubstituteCandidates` | Ranked same-category candidates; `?productId=` required |
| `order-cx` | POST | `/orders/cx` | `packages/modules/order/src/routes.ts` | owner/ops | `orderCxReply` | B.5 autonomous CX reply `{ orderId, query }`; rules-first + optional LLM |
| `order-return-photo` | POST | `/orders/:id/return/photo` | `packages/modules/order/src/routes.ts` | owner/ops | `returnPhotoVerdict` | D.1 lite AI forensics on `{ photoUrl }`; verdict persisted to note store |
| `order-proof-otp` | POST | `/orders/:id/delivery-proof/otp` | `packages/modules/order/src/routes.ts` | rider/ops | `requestDeliveryOtp` | OTP challenge; hash stored; code sent to buyer |
| `order-proof-submit` | POST | `/orders/:id/delivery-proof` | `packages/modules/order/src/routes.ts` | rider/ops | `submitDeliveryProof` | OTP/PHOTO/SIGNATURE → order DELIVERED |
| `order-proof-get` | GET | `/orders/:id/delivery-proof` | `packages/modules/order/src/routes.ts` | buyer owner/assigned rider/ops | `getDeliveryProof` | proof status + attempts, only on the caller's own order or authorized assignment; no OTP hash/nonce |
| `order-cod-get` | GET | `/orders/:id/cod` | `packages/modules/order/src/routes.ts` | rider/ops | `getOrderCod` | due/collected/outstanding |
| `order-cod-attempt-get` | GET | `/orders/:id/cod/collections/:key` | `packages/modules/order/src/routes.ts` | rider/ops | `getOrderCodCollectionAttempt` | Exact keyed receipt for timeout/app-restart recovery; 404 = not recorded |
| `order-cod-collect` | POST | `/orders/:id/cod/collect` | `packages/modules/order/src/routes.ts` | rider/ops | `collectOrderCod` | Required `Idempotency-Key`; durable ledger stores rider-reported CASH/UPI on the existing COD obligation; New UPI collections return `409 DELIVERY_UPI_UNAVAILABLE` until bank/recipient approval; existing exact UPI receipts remain recoverable. PARTIAL/PAID reflect recorded collection, not bank settlement. |
| `order-proof-photo` | POST | `/orders/:id/delivery-proof/photo` | `packages/modules/order/src/routes.ts` | rider | `uploadDeliveryProofPhoto` | Server-stored evidence (base64, ≤5MB) → private `{ url, id }`; SVG/HTML and malformed bytes rejected |
| `order-proof-photo-read` | GET | `/orders/:id/delivery-proof/photo/:photoId` | `packages/modules/order/src/routes.ts` | buyer owner/assigned rider/ops | `getPrivateDeliveryProofPhoto` | Authenticated order-scoped read; verified proof row must reference photo; `private, no-store`; never served from public image route |
| `order-pickup-handover` | POST | `/orders/:id/pickup-handover` | `packages/modules/order/src/routes.ts` | partner/manager/kitchen | `issuePickupHandover` | Short-lived, single-use handover code (feature-gated, default off) |
| `order-cod-fail` | POST | `/orders/:id/cod/fail` | `packages/modules/order/src/routes.ts` | rider/ops | `failOrderCod` | failed collection → reconciliation |
| `order-status` | PATCH | `/orders/:id/status` | `packages/modules/order/src/routes.ts` | JWT; role ACL | `transitionOrderStatus` | Transition + event. PACKED→ASSIGNED requires an active rider (409 ASSIGNMENT_REQUIRED). Cancellation releases stock and delivery consumes it. Same-status replay returns the committed order (200, idempotent — no stock hook/event re-runs) |
| `order-events` | GET | `/orders/:id/events` | `packages/modules/order/src/routes.ts` | same as get | `listOrderEvents` | OrderEvent audit trail |
| `order-timeline` | GET | `/orders/:id/timeline` | `packages/modules/order/src/routes.ts` | same as get | `getOrderTimeline` | Stages 12–13 ETA (`etaMinutes` + `etaMin`/`etaMax` window); 17 rating; 20 deliveryNote; 33 canEditNote. Adds `liveEtaMin`/`liveEtaMax` + `etaBasis` (`rider-position`\|`sla`) + `etaMode` (`road`\|`straight-line`) + `etaDistanceKm` + `etaLastFixAt` |
| `order-eta` | GET | `/orders/:id/eta` | `packages/modules/order/src/routes.ts` | same as get | `getOrderEta` | Live customer ETA: arrival window from the rider's live fix (`basis: rider-position`) or the status estimate (`basis: sla`); `mode` says how the travel time was computed |
| `order-rate` | POST | `/orders/:id/rating` | `packages/modules/order/src/routes.ts` | buyer owner | `rateOrder` | Stage 17 1–5 stars once; Redis |
| `order-rating-get` | GET | `/orders/:id/rating` | `packages/modules/order/src/routes.ts` | same as get | `getOrderRating` | Stage 17 read rating |
| `order-rating-patch` | PATCH | `/orders/:id/rating` | `packages/modules/order/src/routes.ts` | buyer owner | `updateOrderRating` | Stage 51 edit stars/comment |
| `order-rating-delete` | DELETE | `/orders/:id/rating` | `packages/modules/order/src/routes.ts` | buyer owner | `deleteOrderRating` | Stage 37 delete + re-rate |
| `order-note-patch` | PATCH | `/orders/:id/note` | `packages/modules/order/src/routes.ts` | buyer owner | `updateOrderNote` | Stage 33/38 pre-dispatch note edit |
| `order-tip-extra` | POST | `/orders/:id/tip` | `packages/modules/order/src/routes.ts` | buyer owner | `addOrderTipExtra` | Stage 40 post-delivery tip (Redis) |
| `order-tip-edit` | PATCH | `/orders/:id/tip` | `packages/modules/order/src/routes.ts` | buyer owner | `updateOrderTipExtra` | Stage 55 edit tip (must exist) |
| `order-tip-delete` | DELETE | `/orders/:id/tip` | `packages/modules/order/src/routes.ts` | buyer owner | `deleteOrderTipExtra` | Stage 56 remove tip |
| `order-add-items` | POST | `/orders/:id/items` | `packages/modules/order/src/routes.ts` | buyer owner | `addOrderItems` | Required `Idempotency-Key` (8–128 `[A-Za-z0-9._:-]`); durable buyer+order+key mutation journal and per-order lease; same key/same payload resumes or replays, different payload conflicts, new key allows a deliberate identical add; server-priced product and active add-on customizations (client `pricePaisa` ignored); stock reserve/rollback and payment/order append recovery; real PSP increases or confirmed-payment decreases are refused with safe stock compensation; mock increases use confirmed-state monotonic CAS; non-integer or out-of-PostgreSQL-Int32 order/COD amounts reject as `409 ADD_ITEMS_TOTAL_OUT_OF_RANGE` before effects; status transitions blocked while saga incomplete |
| `order-return` | POST | `/orders/:id/return` | `packages/modules/order/src/routes.ts` | buyer owner | `requestOrderReturn` | Legacy order-return route; separate `/returns` module also exists. Stage 6 + 32 `{ reason?, code?, evidence? }` (evidence requires code or reason) |
| `order-return-complete` | POST | `/orders/:id/return/complete` | `packages/modules/order/src/routes.ts` | ops | `completeOrderReturn` | RETURNED + restock + Stage 9 refund meta |
| `order-cancel` | POST | `/orders/:id/cancel` | `packages/modules/order/src/routes.ts` | ACL; support refunds require linked OPEN/RESOLVED refund-intent case | `cancelOrder` | `{ reason?, code?, caseId? }`; case rechecked at auto-refund callback |
| `order-merchant-reject` | POST | `/orders/:id/merchant-reject` | `packages/modules/order/src/routes.ts` | kitchen/partner/manager/admin | `merchantRejectOrder` | Mode F refuse; `{ code, reason?, productIds? }`; IOOS unlists items |
| `order-mac` | POST | `/orders/:id/mac` | `packages/modules/order/src/routes.ts` | kitchen/partner/manager/admin | `decideMerchantCancel` | Mode F answer a parked buyer cancel `{ decision }` |
| `order-settle` | POST | `/orders/:id/settle` | `packages/modules/order/src/routes.ts` | admin/support/manager | `settleOrder` | Stage 11 settle to SETTLED |

### Order validators

| Schema | Fields |
| --- | --- |
| Create | `storeId` (uuid), `items[]` min 1 × `{ productId uuid, quantity int > 0 }` |
| Status | `status` must be a known order status key; `reason` optional ≤200; `prepMinutes` optional int 1–180 (stored on STORE_ACCEPTED only) |

State machine source: `packages/modules/order/src/state-machine.ts`. Domain narrative: [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md).

---

## Domain: Payments (`@faltu/modules/payment`)

Mount prefix: `/payments`

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `payment-list` | GET | `/payments` | `packages/modules/payment/src/routes.ts` | admin/support | `listPayments` | Optional `?status=` |
| `payment-methods` | GET | `/payments/methods` | `packages/modules/payment/src/routes.ts` | Public; read-only | `getPaymentMethods` | Non-cacheable COD and YouPI sandbox UPI availability. No credentials or financial authority. |
| `payment-checkout` | POST | `/payments/checkout` | `packages/modules/payment/src/routes.ts` | JWT; `userId` = `sub` | `createPaymentCheckout` | Require authoritative order owner/total/status validation; reject COD orders (`DELIVERY_TENDER_NOT_PREPAID`); create `PENDING` YouPI-only payment and persist unique `youpiPaymentId`, recheck after provider I/O, and withhold hosted URL if cancelled or repriced; optional `Idempotency-Key` → same key+body reuses existing payment and provider session (200), different body → `409 IDEMPOTENCY_KEY_CONFLICT`; `cardToken` is rejected (UPI-only). Production prepaid is disabled. |
| `payment-get` | GET | `/payments/:id` | `packages/modules/payment/src/routes.ts` | JWT; owner or admin | `getPayment` | Read payment; `404` if missing/unauthorized |
| `payment-confirm` | POST | `/payments/:id/confirm` 🔑 | `packages/modules/payment/src/routes.ts` | JWT; owner or admin | `confirmPayment` | Always 403 in deployed monolith; provider payments cannot be confirmed directly, even with no PSP configured |
| `payment-webhook` | POST | `/payments/webhook` 🔑 | `packages/modules/payment/src/routes.ts` | disabled in monolith | `paymentWebhook` | Retired gateway callback handler returns 404 in deployed monolith; no financial state mutation |
| `payment-youpi-webhook` | POST | `/payments/youpi/webhook` | `packages/modules/payment/src/routes.ts` | YouPI raw-body HMAC; V2 timestamp + delivery ID when supplied | `youpiPaymentWebhook` | Non-production advisory; requires signed `orderId=Payment.id` and signed `paymentId=Payment.youpiPaymentId`; missing session link returns retryable 503, session mismatch or delivery ID collision returns 409; signed receipts dedupe before 202 (`duplicate` flag). Never changes Payment, Order, Inventory or Refund states |
| `payment-by-order` | GET | `/payments/by-order/:orderId` | `packages/modules/payment/src/routes.ts` | owner/admin/support | `getPaymentByOrder` | Lookup by order |
| `payment-refund` | POST | `/payments/:id/refund` | `packages/modules/payment/src/routes.ts` | admin/support | `refundPayment` | Admin omits `caseId`; Support requires exact-order buyer-owned non-rider refund-intent OPEN/RESOLVED case. Durable PENDING ledger claim before bounded PSP I/O; Support audit note/stamp after processing. Non-Support `caseId` rejected (R7) |
| `listRefunds` | GET | `/payments/refunds` | `packages/modules/payment/src/routes.ts` | admin/support | `listRefunds` | Refund ledger rows + window rollup (total/processed amounts) (R4) |
| `payment-refund-advice` | GET | `/payments/:id/refund-advice` | `packages/modules/payment/src/routes.ts` | admin/support | `getRefundAdvice` | assessRefund rules |

### Payment validators

| Schema | Fields |
| --- | --- |
| Checkout | `orderId` (uuid); optional `amountPaisa`, `provider` (defaults YouPI; rejects Razorpay/mock; refuses with ONLINE_PAYMENT_UNAVAILABLE outside sandbox; authoritative order lookup required (missing lookup returns 503); validates owner, amount (positive Int32) and status before and after gateway I/O) |
| Webhook | `paymentId` (uuid), `gatewayTxId` (string); header `x-webhook-secret` |
| Confirm | `gatewayTxId` (string, min 1) — `validate(confirmSchema)` → 400 on failure |

---

## Domain: Inventory (`@faltu/modules/inventory`)

Mount prefix: `/inventory`

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `inventory-list-store` | GET | `/inventory/:storeId` | `packages/modules/inventory/src/routes.ts` | JWT | `listStoreInventory` | Levels for all products with slots (optional `?productIds=`) |
| `inventory-summary` | GET | `/inventory/:storeId/summary` | `packages/modules/inventory/src/routes.ts` | JWT | `getStoreInventorySummary` | Bounded out/low/total counts for dashboards |
| `inventory-level` | GET | `/inventory/:storeId/:productId` | `packages/modules/inventory/src/routes.ts` | JWT | `getInventoryLevel` | AVAILABLE / reserved / consumed; zeros if none |
| `inventory-restock` | POST | `/inventory/:storeId/:productId/restock` | `packages/modules/inventory/src/routes.ts` | admin or partner(store) | `restockInventory` | Increment AVAILABLE; returns level |
| `inventory-count` | POST | `/inventory/:storeId/count` | `packages/modules/inventory/src/routes.ts` | admin or partner(store) | `postInventoryCount` | Cycle count; absolute AVAILABLE, submitted lines only. Optional `reason` (≤200); each row stores the JWT-derived `actorId`/`actorRole`. Optional `Idempotency-Key`: a committed retry replays the first attribution |
| `inventory-adjustments` | GET | `/inventory/:storeId/adjustments` | `packages/modules/inventory/src/routes.ts` | admin or partner(store) | `listStoreAdjustments` | Cycle-count audit trail with `actorId`/`actorRole`/`reason` (null only on rows predating attribution); restocks are not recorded; `?limit=` (default 50, max 200) |
| `inventory-reserve` | POST | `/inventory/:storeId/reserve` | `packages/modules/inventory/src/routes.ts` | JWT | `reserveStock` | Conditional AVAILABLE→HARD; 409 if short. Optional `Idempotency-Key` header: same key + same body replays the recorded response; different body → 409 `IDEMPOTENCY_KEY_CONFLICT` |
| `inventory-release` | POST | `/inventory/:storeId/release` | `packages/modules/inventory/src/routes.ts` | JWT | `releaseStock` | Conditional HARD→AVAILABLE. Optional `Idempotency-Key` (same replay semantics: replay 200, different body 409 `IDEMPOTENCY_KEY_CONFLICT`) |
| `inventory-consume` | POST | `/inventory/:storeId/consume` | `packages/modules/inventory/src/routes.ts` | JWT | `consumeStock` | Conditional HARD→CONSUMED. Optional `Idempotency-Key` (same replay semantics) |
| `inventory-promote` | POST | `/inventory/:storeId/promote` | `packages/modules/inventory/src/routes.ts` | JWT | `promoteStock` | SOFT→HARD; fresh AVAILABLE fallback. Optional `Idempotency-Key` (same replay semantics) |
| `inventory-soft-reserve` | POST | `/inventory/:storeId/soft-reserve` | `packages/modules/inventory/src/routes.ts` | JWT | `softReserveStock` | TTL-bound AVAILABLE→SOFT hold. Optional `Idempotency-Key` (same replay semantics) |
| `inventory-release-soft` | POST | `/inventory/:storeId/release-soft` | `packages/modules/inventory/src/routes.ts` | JWT | `releaseSoftStock` | Best-effort SOFT→AVAILABLE. Optional `Idempotency-Key` (same replay semantics) |
| `inventory-reconcile` | GET | `/inventory/:storeId/reconcile` | `packages/modules/inventory/src/routes.ts` | JWT | `reconcileStoreInventory` | Read-only check (negative balances, terminal hook/journal mismatches, and mature unlinked order-create reservation journal evidence); store-first and pending-claim correlation scans capped at 500 each; separate 500-row mature substitution-journal reverse correlation detects potential unlinked reservations and conflicting evidence; no stock/claim mutation |

### Inventory idempotency

All inventory POST mutations (reserve / release / consume / promote / soft-reserve / release-soft / count / restock) accept the optional `Idempotency-Key` header (8–128 chars of `[A-Za-z0-9._:-]`, legacy alias `X-Idempotency-Key`). Same key + same body → the recorded response is replayed; same key + different body → 409 `IDEMPOTENCY_KEY_CONFLICT`; key scoped to the caller, route and store, held in Redis 24h; a failed attempt releases the claim so a genuine retry re-executes. No header → legacy behaviour.

### Inventory validators

| Schema | Fields |
| --- | --- |
| Path params | `storeId` (uuid), `productId` (uuid) |
| Restock body | `quantity` (int > 0) |

Internal `reserve` / `release` / `consume` are used by order composition, not as public HTTP (except restock).

---

## Domain: Cart (in-memory)

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `cart-get` | GET | `/cart` | `packages/modules/cart/src/routes.ts` | JWT | `getCart` | Shared cart. A missing key means empty. Unavailable store returns 503 CART_UNAVAILABLE |
| `cart-stock-check` | GET | `/cart/stock-check` | `packages/modules/cart/src/routes.ts` | JWT | `checkCartStock` | Grocery AVAILABLE plus unexpired own holds. Listed menu lines return `available: null`. Unavailable dishes or outlets return 409. |
| `cart-trim-stock` | POST | `/cart/trim-stock` | `packages/modules/cart/src/routes.ts` | JWT | `trimCartStock` | Stage 26 trim to available. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `cart-pin-get` | GET | `/cart/pin` | `packages/modules/cart/src/routes.ts` | JWT | `getDeliveryPin` | Stage 27/49 pin + label |
| `cart-pin-set` | PUT | `/cart/pin` | `packages/modules/cart/src/routes.ts` | JWT | `setDeliveryPin` | Stage 27/49 save pin + label |
| `cart-pin-clear` | DELETE | `/cart/pin` | `packages/modules/cart/src/routes.ts` | JWT | `clearDeliveryPin` | Stage 27 clear pin |
| `cart-pins-list` | GET | `/cart/pins` | `packages/modules/cart/src/routes.ts` | JWT | `listDeliveryPins` | Stage 54 address book |
| `cart-pins-add` | POST | `/cart/pins` | `packages/modules/cart/src/routes.ts` | JWT | `addDeliveryPin` | Stage 54 add (max 5) |
| `cart-pins-clear` | DELETE | `/cart/pins` | `packages/modules/cart/src/routes.ts` | JWT | `clearDeliveryPins` | Stage 68 clear book |
| `cart-pins-remove` | DELETE | `/cart/pins/:addressId` | `packages/modules/cart/src/routes.ts` | JWT | `removeDeliveryPin` | Stage 54 remove |
| `cart-pins-update` | PATCH | `/cart/pins/:addressId` | `packages/modules/cart/src/routes.ts` | JWT | `updateDeliveryPin` | Stage 57 edit fields |
| `cart-pins-use` | POST | `/cart/pins/:addressId/use` | `packages/modules/cart/src/routes.ts` | JWT | `useDeliveryPin` | Stage 54 → primary pin |
| `cart-replace` | PUT | `/cart` | `packages/modules/cart/src/routes.ts` | JWT | `replaceCart` | Validate the restaurant menu before replacing lines. Preserve the basket on 409. |
| `cart-clear` | DELETE | `/cart` | `packages/modules/cart/src/routes.ts` | JWT | `clearCart` | Empty. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `cart-add` | POST | `/cart/items` | `packages/modules/cart/src/routes.ts` | JWT | `addCartItem` | Merge qty; rejects cross-store add with 409 `CART_STORE_MISMATCH`; customizations supported. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `cart-add-stock` | POST | `/cart/items` | `packages/modules/cart/src/routes.ts` | JWT | `addCartItem` | Stage 44 stock cap; store mismatch rejected before stock reservation |
| `cart-set-qty-bulk` | PATCH | `/cart/items` | `packages/modules/cart/src/routes.ts` | JWT | `setCartItemQuantities` | Stage 50 bulk qty. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `cart-set-qty` | PATCH | `/cart/items/:productId` | `packages/modules/cart/src/routes.ts` | JWT | `setCartItemQuantity` | Stage 22/41 qty + stock cap. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `cart-remove` | DELETE | `/cart/items/:productId` | `packages/modules/cart/src/routes.ts` | JWT | `removeCartItem` | Drop line. On 409 `CART_CHANGED`, reload the cart before retrying. |
| `cart-checkout-quote` | POST | `/cart/quote` | `packages/modules/cart/src/routes.ts` | JWT | `quoteCheckout` | Read-only server price/fee/promo quote; production derives absent city from persisted cart store through injected `resolveStoreCity` (never default Gurgaon); client/saved city validated by `assertStoreCityMatches`; missing mapping fails closed before fees/HARD stock; PREPAID and omitted tender refused when sandbox PSP disabled; 120s expiry; no-store |
| `cart-checkout` | POST | `/cart/checkout` | `packages/modules/cart/src/routes.ts` | JWT | `checkoutCart` | Requires valid buyer/cart/options-bound quoteId; rejects unavailable PREPAID (including omitted tender) before order/stock changes; COD remains usable; revalidates combined grocery availability or menu sellability, prices, production pin, store-derived city when omitted, explicit city/store match and city fee before HARD inventory mutation; monolith injects both `resolveStoreCity` and `assertStoreCityMatches` via `checkout-store-city` |
| `cart-apply-promo` | POST | `/cart/apply-promo` | `packages/modules/cart/src/routes.ts` | JWT | `applyPromo` | Stage 15 preview promo discount |
| `config-promos` | GET | `/config/promos` | `packages/modules/config/src/routes.ts` | JWT | `listPromos` | Stage 15–16 promo list |
| `config-promo` | GET | `/config/promos/:code` | `packages/modules/config/src/routes.ts` | JWT | `getPromo` | One promo |
| `config-promo-update` | PATCH | `/config/promos/:code` | `packages/modules/config/src/routes.ts` | admin | `updatePromo` | Stage 16 Redis overlay |
| `cart-reorder` | POST | `/cart/reorder` | `packages/modules/cart/src/routes.ts` | JWT | `reorderCart` | Recheck restaurant dishes before copying past order lines. |
| `cart-reorder-ai` | POST | `/cart/reorder-ai` | `packages/modules/cart/src/routes.ts` | JWT | `reorderAi` | Recheck restaurant dishes before replacing the cart. Roadmap 2.5 AI pick of best recent order (LLM seam, deterministic fallback); 409 `FEATURE_DISABLED`/`REORDER_NOT_CONFIGURED` |

---

## Domain: Config (cities + flags)

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `config-city-draft-create` | POST | `/config/city-launch-drafts` | `packages/modules/config/src/routes.ts` | admin | `createCityLaunchDraft` | Strict draft-only PostgreSQL record; never serviceable, no inferred city defaults |
| `config-city-draft-get` | GET | `/config/city-launch-drafts/:slug` | `packages/modules/config/src/routes.ts` | admin | `getCityLaunchDraft` | Read-only admin DRAFT proposal + assessed required configuration, invalid fields and unresolved approvals; `publishAllowed:false`, no activation |
| `config-cities` | GET | `/config/cities` | `packages/modules/config/src/routes.ts` | JWT | `listCities` | Built-in + Redis overlay |
| `config-city` | GET | `/config/cities/:slug` | `packages/modules/config/src/routes.ts` | JWT | `getCity` | One city |
| `config-serviceability` | GET | `/config/serviceability` | `packages/modules/config/src/routes.ts` | JWT | `checkServiceability` | GeoHash candidates, raw distance ≤ min(5 km, city, outlet), intake and hours. `scope` identifies store or city. |
| `config-serviceability-reload` | POST | `/config/serviceability/reload` | `packages/modules/config/src/routes.ts` | admin | `rebuildServiceabilityIndex` | Rebuild GeoHash coverage index |
| `config-store-geo` | PATCH | `/config/stores/:storeId/geo` | `packages/modules/config/src/routes.ts` | admin | `setStoreGeo` | Set outlet coords/radius and optional configured `citySlug`; exact city hours resolve from Store.citySlug; unknown city mapping or explicit mapping without outlet coords fails closed |
| `config-flags` | GET | `/config/flags` | `packages/modules/config/src/routes.ts` | JWT | `listFlags` | Built-in + `faltu:flags` |
| `config-flag` | GET | `/config/flags/:key` | `packages/modules/config/src/routes.ts` | JWT | `getFlag` | One flag; killSwitch force-off |
| `config-flag-update` | PATCH | `/config/flags/:key` | `packages/modules/config/src/routes.ts` | admin | `updateFlag` | Write Redis overlay |
| `config-city-update` | PATCH | `/config/cities/:slug` | `packages/modules/config/src/routes.ts` | admin | `updateCity` | Hot-update Redis overlay (whitelisted fields incl. surge `peakBands`) |
| `webhooks-list` | GET | `/webhooks` | `packages/modules/webhooks/src/routes.ts` | admin | `listWebhooks` | Partner endpoints; `?storeId=` filter; secrets omitted |
| `webhooks-create` | POST | `/webhooks` | `packages/modules/webhooks/src/routes.ts` | admin | `createWebhook` | Secret returned once; URL host must be public (SSRF guard) |
| `webhooks-update` | PATCH | `/webhooks/:id` | `packages/modules/webhooks/src/routes.ts` | admin | `updateWebhook` | Re-enable resets failure streak; URL host must be public (SSRF guard) |
| `webhooks-delete` | DELETE | `/webhooks/:id` | `packages/modules/webhooks/src/routes.ts` | admin | `deleteWebhook` | Remove endpoint |
| `moderation-moderate` | POST | `/moderation/moderate` | `packages/modules/moderation/src/routes.ts` | admin | `moderateContent` | Stage 1 pre-filter + policy; BLOCK/FLAG → review queue; bounded worker saturation → retryable 503 `MODERATION_CAPACITY` before persistence |
| `moderation-classify` | POST | `/moderation/classify` | `packages/modules/moderation/src/routes.ts` | admin | `classifyForReview` | Advisory classes + optional `llm` + `ticket` routing intent |
| `moderation-blocklist-list` | GET | `/moderation/blocklist` | `packages/modules/moderation/src/routes.ts` | admin | `listBlocklist` | Enabled zero-ML rules |
| `moderation-blocklist-create` | POST | `/moderation/blocklist` | `packages/modules/moderation/src/routes.ts` | admin | `createBlocklistEntry` | exact/regex, BLOCK/FLAG; worker validation capacity → retryable 503 |
| `moderation-blocklist-delete` | DELETE | `/moderation/blocklist/:id` | `packages/modules/moderation/src/routes.ts` | admin | `deleteBlocklistEntry` | Remove rule |
| `moderation-queue-list` | GET | `/moderation/queue` | `packages/modules/moderation/src/routes.ts` | admin | `listModerationQueue` | `?status=` filter |
| `moderation-queue-review` | PATCH | `/moderation/queue/:id` | `packages/modules/moderation/src/routes.ts` | admin | `reviewModerationItem` | APPROVE overrules; REJECT keeps; ESCALATE |
| `moderation-reply-suggestions` | POST | `/moderation/reply-suggestions` | `packages/modules/moderation/src/routes.ts` | admin | `moderationReplySuggestions` | B.6 AI reply drafts `{ text }` → `{ drafts }`; Ollama when `LLM_ENABLED=1`, else canned |
| `moderation-rules-list` | GET | `/moderation/rules` | `packages/modules/moderation/src/routes.ts` | admin | `listModerationRules` | All policy rules incl. disabled |
| `moderation-rules-create` | POST | `/moderation/rules` | `packages/modules/moderation/src/routes.ts` | admin | `createModerationRule` | `{ name, pattern, action?, reason?, excludeCategories? }` → 201; worker validation capacity → retryable 503 |
| `moderation-rules-update` | PATCH | `/moderation/rules/:id` | `packages/modules/moderation/src/routes.ts` | admin | `updateModerationRule` | Patch pattern/action/reason/excludeCategories/enabled; pattern validation capacity → retryable 503 |
| `moderation-rules-delete` | DELETE | `/moderation/rules/:id` | `packages/modules/moderation/src/routes.ts` | admin | `deleteModerationRule` | 204 |
| `moderation-sla-scan` | POST | `/moderation/sla-scan` | `packages/modules/moderation/src/routes.ts` | admin | `moderationSlaScan` | Idempotent PENDING→ESCALATED past SLA; `{ olderThanMs? }` → `{ escalated, count }` |

---

## Domain: Catalog

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `favorites-list` | GET | `/favorites` | `packages/modules/cart/src/favorites-routes.ts` | JWT | `listFavorites` | Stage 19/36/47/61/69 + storeId/limit/offset |
| `favorites-add` | POST | `/favorites` | `packages/modules/cart/src/favorites-routes.ts` | JWT | `addFavorite` | Stage 19 save product |
| `favorites-clear` | DELETE | `/favorites` | `packages/modules/cart/src/favorites-routes.ts` | JWT | `clearFavorites` | Stage 30 clear all |
| `favorites-to-cart` | POST | `/favorites/to-cart` | `packages/modules/cart/src/favorites-routes.ts` | JWT | `favoritesToCart` | Stage 23/42/45/48 clear + storeId + qty |
| `favorites-remove` | DELETE | `/favorites/:productId` | `packages/modules/cart/src/favorites-routes.ts` | JWT | `removeFavorite` | Stage 19 unsave |
| `feed-home` | GET | `/feed/home` | `packages/modules/catalog/src/routes.ts` | JWT | `getHomeFeed` | Personalised discovery rails (time-of-day + order history) |
| `store-list` | GET | `/stores` | `packages/modules/catalog/src/routes.ts` | JWT | `listStores` | Cap 100; Stage 18 `rating` embed; `cuisine`/`imageUrl` |
| `store-get` | GET | `/stores/:storeId` | `packages/modules/catalog/src/routes.ts` | JWT | `getStore` | Profile + Stage 18 `rating`; `cuisine`/`imageUrl` |
| `store-set-open` | PATCH | `/stores/:storeId/open` | `packages/modules/catalog/src/routes.ts` | partner, manager, admin | `setStoreOpen` | Manual `isOpen`. Not Busy/Paused. 403 while the store is unapproved |
| `store-set-intake` | PATCH | `/stores/:storeId/intake` | `packages/modules/catalog/src/routes.ts` | partner, manager, admin | `setStoreIntake` | OPEN/BUSY/PAUSED/CLOSED. 403 while the store is unapproved |
| `store-approve` | POST | `/stores/:storeId/approve` | `packages/modules/catalog/src/routes.ts` | admin | `approveStore` | Stamps `Store.approvedAt` — a self-registered restaurant can then open intake |
| `store-scan-barcode` | GET | `/stores/:storeId/scan` | `packages/modules/catalog/src/routes.ts` | JWT | `scanProductByBarcode` | Exact GTIN hit; 404 if unknown |
| `me-stores` | GET | `/me/stores` | `packages/modules/catalog/src/routes.ts` | JWT | `listMyStores` | Stores owned by this partner (`id`, `name`, `isOpen`, `intakeMode`) |
| `me-switch-store` | POST | `/me/switch-store` | `packages/modules/catalog/src/routes.ts` | JWT | `switchStore` | New token scoped to that store |
| `order-picklist` | GET | `/orders/:id/picklist` | `packages/modules/order/src/routes.ts` | owner / matching store staff / admin / support | `getOrderPicklist` | Server-owned, read-only pick progress for operational consoles |
| `order-picklist-item-set` | PATCH | `/orders/:id/picklist/item` | `packages/modules/order/src/routes.ts` | assigned picker | `setPickItemPickedQty` | Requires `PICKING` and persisted `pickerId === auth.sub`; short-pick reason (DAMAGED/EXPIRED/NOT_STOCKED) |
| `store-products` | GET | `/stores/:storeId/products` | `packages/modules/catalog/src/routes.ts` | JWT | `listStoreProducts` | List/filter; Stage 24 `available`; Stage 35 `inStock`; `variantGroupId` siblings; `veg` dietary flag |
| `product-create` | POST | `/stores/:storeId/products` | `packages/modules/catalog/src/routes.ts` | partner, manager, admin | `createStoreProduct` | Create SKU: `name` + `pricePaisa` (int paisa ≥ 1) required; 201 → row; 403 wrong store |
| `product-get` | GET | `/products/:productId` | `packages/modules/catalog/src/routes.ts` | JWT | `getProduct` | PDP authoritative single product (brand/pack/unit/mrp/variant + live stock); 404 unknown id |
| `product-update` | PATCH | `/products/:productId` | `packages/modules/catalog/src/routes.ts` | partner, manager, admin | `updateProduct` | Partial update (known keys only; money int paisa); ≥1 field; 404 unknown; 403 wrong store |
| `catalog-search` | GET | `/catalog/search` | `packages/modules/catalog/src/routes.ts` | JWT | `searchCatalogProducts` | Facets + Stage 24 stock + Stage 35 `inStock` · `brand` filter |
| `catalog-search-global` | GET | `/catalog/search/global` | `packages/modules/catalog/src/routes.ts` | JWT | `searchGlobalProducts` | Cross-store search (Buyer global): mode-scoped store pool + matched stores + exact facets + `total` |

---

## Domain: Dispatch (manual assign)

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `dispatch-queue` | GET | `/dispatch/queue` | `packages/modules/dispatch/src/routes.ts` | ops JWT | `listDispatchQueue` | PACKED+ASSIGNED + assignment |
| `dispatch-mine` | GET | `/dispatch/my-assignments` | `packages/modules/dispatch/src/routes.ts` | rider (+ admin/support `?riderId`) | `listMyDispatchAssignments` | Active jobs for rider |
| `dispatch-my-history` | GET | `/dispatch/my-history` | `packages/modules/dispatch/src/routes.ts` | rider | `listMyDispatchHistory` | Terminal deliveries (DELIVERED/FAILED/RETURNED) |
| `dispatch-loads` | GET | `/dispatch/loads` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `listDispatchLoads` | Active + optional lat/lng/distanceKm |
| `dispatch-loc-post` | POST | `/dispatch/location` | `packages/modules/dispatch/src/routes.ts` | rider | `updateDispatchLocation` | GPS ping |
| `dispatch-loc-get` | GET | `/dispatch/location/:riderId` | `packages/modules/dispatch/src/routes.ts` | rider/ops/buyer (assigned) | `getDispatchLocation` | One location |
| `dispatch-locs` | GET | `/dispatch/locations` | `packages/modules/dispatch/src/routes.ts` | ops/rider | `listDispatchLocations` | Pool locations |
| `dispatch-get` | GET | `/dispatch/assignments/:orderId` | `packages/modules/dispatch/src/routes.ts` | JWT | `getDispatchAssignment` | Assignment row |
| `dispatch-assign` | POST | `/dispatch/assign` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `assignDispatch` | Atomic PACKED→ASSIGNED claim. Same rider can replay. No overwrite (409 ASSIGNMENT_EXISTS). Missing adapter returns 503 ASSIGNMENT_UNAVAILABLE. Production explicitly requires riderId, database rider role, online TTL heartbeat and real pickup/drop-off points. Checks eligibility before writing. No demo default. |
| `dispatch-auto` | POST | `/dispatch/auto-assign` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `autoAssignDispatch` | Production fail-closed `FEATURE_DISABLED` until approved store-scoped rider membership/capacity is verified; demo-only greedy assignment remains available in development. |
| `dispatch-offers` | POST | `/dispatch/offers` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `createDispatchOffers` | top-N on PACKED; production filters all rider candidates by current online heartbeat and persisted rider-role identity; missing store/customer pin escalates without offers; zero configured pool returns no offers. Forced riders do not bypass live checks. |
| `dispatch-my-offers` | GET | `/dispatch/my-offers` | `packages/modules/dispatch/src/routes.ts` | rider | `listMyDispatchOffers` | open offers; lazy expiry sweep |
| `dispatch-availability-get` | GET | `/dispatch/availability` | `packages/modules/dispatch/src/routes.ts` | rider | `getRiderAvailability` | online/offline gate; heartbeat TTL |
| `dispatch-availability-set` | POST | `/dispatch/availability` | `packages/modules/dispatch/src/routes.ts` | rider | `setRiderAvailability` | `{ online, intent?, heartbeat? }`; heartbeat renews only, never creates/revives; legacy offline→online 409 `CLIENT_UPGRADE_REQUIRED`; offline excluded from offers |
| `dispatch-contact-capability` | GET | `/dispatch/contact-capability` | `packages/modules/dispatch/src/routes.ts` | rider | `getRiderContactCapability` | server-configured provider capability only; private/no-store; default disabled |
| `dispatch-contact-session` | POST | `/dispatch/orders/:orderId/contact-session` | `packages/modules/dispatch/src/routes.ts` + monolith `dispatchDeps` | current assigned rider | `createRiderContactSession` | strict UUID; active assignment/status rechecked; one-way Exotel virtual number; no raw phone response; default disabled |
| `dispatch-batch-status` | GET | `/dispatch/batch/status` | `packages/modules/dispatch/src/routes.ts` | admin | `batchCollectorStatus` | peak window collector state |
| `dispatch-batch-flush` | POST | `/dispatch/batch/flush` | `packages/modules/dispatch/src/routes.ts` | admin | `flushBatchAssignments` | force-flush queued jobs via Hungarian |
| `dispatch-batch-peak` | PATCH | `/dispatch/batch/peak` | `packages/modules/dispatch/src/routes.ts` | admin | `setBatchPeakOverride` | ops peak-mode override |
| `dispatch-offer-accept` | POST | `/dispatch/offers/:orderId/accept` | `packages/modules/dispatch/src/routes.ts` | rider | `acceptDispatchOffer` | First claim commits the current offer, rival withdrawals, assignment and PACKED→ASSIGNED event together (409 on lost claim, 503 if unwired). Production rechecks current online heartbeat, persisted rider identity and real coordinates before the claim. The server rejects a reissue during processing. A tap arriving after reissue targets the current offer. |
| `dispatch-offer-decline` | POST | `/dispatch/offers/:orderId/decline` | `packages/modules/dispatch/src/routes.ts` | rider | `declineDispatchOffer` | own offer closes; rivals stay open; PACKED |
| `dispatch-surge` | GET | `/dispatch/surge` | `packages/modules/dispatch/src/routes.ts` | ops JWT | `getSurgeStatus` | rule-based multiplier ≤ 3.0; demand/supply breakdown |
| `dispatch-surge-zones` | GET | `/dispatch/surge/zones` | `packages/modules/dispatch/src/routes.ts` | any JWT | `listSurgeZones` | H3 res-7 zones; 5-min precompute cache |
| `dispatch-loc-batch` | POST | `/dispatch/location/batch` | `packages/modules/dispatch/src/routes.ts` | rider | `ingestLocationBatch` | up to 20 pings; staleness guards; 10s throttle |
| `dispatch-nearest-h3` | GET | `/dispatch/nearest` | `packages/modules/dispatch/src/routes.ts` | rider/ops | `findNearestRidersH3` | res-9 kRing ≤ 4; 422 OUT_OF_BOUNDS |
| `dispatch-reposition` | GET | `/dispatch/reposition-suggestions` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `dispatchRepositionSuggestions` | Advisory pre-positioning; `?minDemandMultiplier=` ≥1 `?limit=` 1–100 |
| `dispatch-escalations` | GET | `/dispatch/escalations` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `listDispatchEscalations` | Capped log; partner/manager filtered by database-authorized target order store; admin/support global |
| `dispatch-escalation-resolve` | POST | `/dispatch/escalations/:id/resolve` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `resolveDispatchEscalation` | `{ note? }` ≤500; partner/manager require target-order store authorization; idempotent |
| `dispatch-escalation-reassign` | POST | `/dispatch/escalations/:id/reassign` | `packages/modules/dispatch/src/routes.ts` | partner/manager/admin/support | `reassignDispatchEscalation` | `{ riderId, note? }` → 201; partner/manager require target-order store authorization. Closes escalation on success. Cannot replace a winner (409). |
| `catalog-recommendations` | GET | `/stores/:storeId/recommendations` | `packages/modules/catalog/src/routes.ts` | any JWT | `listStoreRecommendations` | co-purchase + popularity on OrderItem history |
| `catalog-store-ratings` | GET | `/stores/:storeId/ratings` | `packages/modules/catalog/src/routes.ts` | partner/manager (own store); admin/support | `listStoreOrderRatings` | store rating aggregate + recent order ratings (no buyer identity); `?limit=` 1–50, `?stars=` 1–5, `?q=` text match |
| `catalog-store-rating-reply` | PATCH | `/stores/:storeId/ratings/:orderId` | `packages/modules/catalog/src/routes.ts` | partner/manager (own store); admin/support | `replyStoreRating` | `{ reply }` 1–300 chars → 200 updated rating item; 404 order not in store / no rating |
| `catalog-business-report` | GET | `/business/report` | `packages/modules/catalog/src/routes.ts` | partner (own outlets); admin/support; store staff (own store) | `getBusinessReport` | Swiggy "All Outlets" business card: one report across the scope; `?days=` 1–30, `?storeIds=` narrows (never widens) |
| `catalog-store-report` | GET | `/stores/:storeId/report` | `packages/modules/catalog/src/routes.ts` | partner/manager (own store); admin/support | `getStoreReport` | Owner's Hub aggregates: trailing `?days=` 1–30 (default 7) completed sales/orders + cancelled, previous equal window for deltas, today's sales by local hour (no buyer identity) |
| `catalog-store-customer-counts` | GET | `/stores/:storeId/customer-counts` | `packages/modules/catalog/src/routes.ts` | partner/manager (own store); admin/support | `customerOrderCounts` | real per-buyer order counts (ordinals): `?buyerIds=` comma UUID list, max 200; one order groupBy at the composition root (`buyerOrderCounts` in order module) |
| `catalog-store-dish-ratings` | GET | `/stores/:storeId/dish-ratings` | `packages/modules/catalog/src/routes.ts` | partner/manager (own store); admin/support | `dishRatings` | per-dish avg stars (feedback drill): dishes ranked by rated units `{ productId, name?, avg, orders }`; `?limit=` 1–25 default 10; derived at the composition root from recent rated orders (KV blobs) × items, unit-weighted |
| `compliance-welfare` | GET | `/compliance/welfare/:state/:quarter` | `packages/modules/compliance/src/routes.ts` | ops JWT | `getWelfareSummary` | rides by class + feePaisa + filing merge |
| `compliance-filing` | POST | `/compliance/welfare/:state/:quarter/filing` | `packages/modules/compliance/src/routes.ts` | admin/support | `markWelfareFilingDeposited` | idempotent upsert 🔑 |
| `compliance-my-welfare` | GET | `/compliance/welfare/me` | `packages/modules/compliance/src/routes.ts` | JWT | `getMyWelfare` | own accrual summary + totals + per-quarter |
| `compliance-accruals` | GET | `/compliance/accruals` | `packages/modules/compliance/src/routes.ts` | ops JWT | `listWelfareAccruals` | filters riderId/state/quarter/limit |
| `returns-create` | POST | `/returns` | `packages/modules/returns/src/routes.ts` | buyer | `createReturnRequest` | order gate → RETURN_REQUESTED + PENDING row |
| `returns-list` | GET | `/returns` | `packages/modules/returns/src/routes.ts` | buyer (own) / admin/support | `listReturnRequests` | filters status/limit |
| `returns-get` | GET | `/returns/:id` | `packages/modules/returns/src/routes.ts` | owner / admin/support | `getReturnRequest` | one row |
| `returns-cancel` | POST | `/returns/:id/cancel` | `packages/modules/returns/src/routes.ts` | buyer (owner) | `cancelReturnRequest` | PENDING only |
| `returns-inspect` | POST | `/returns/:id/inspect` | `packages/modules/returns/src/routes.ts` | admin/support | `inspectReturnRequest` | verified → refund+restock; rejected → order REJECTED |
| `returns-resolve` | POST | `/returns/:id/resolve` | `packages/modules/returns/src/routes.ts` | admin | `resolveReturnRequest` | override type/amount/notes; REJECTED → order REJECTED |
| `support-create` | POST | `/support` | `packages/modules/support/src/routes.ts` | buyer or rider | `createSupportCase` | The same actor and Idempotency-Key return the same case. Different payload returns 409. |
| `support-list` | GET | `/support` | `packages/modules/support/src/routes.ts` | buyer (own) / admin/support | `listSupportCases` | filters status/limit |
| `support-get` | GET | `/support/:id` | `packages/modules/support/src/routes.ts` | owner / admin/support | `getSupportCase` | one row + messages |
| `getSupportCaseTimeline` | GET | `/support/:id/timeline` | `packages/modules/support/src/routes.ts` | owner / admin/support | `getSupportCaseTimeline` | case messages merged with the order's authoritative event trail, ordered by time (W7) |
| `support-reply` | POST | `/support/:id/replies` | `packages/modules/support/src/routes.ts` | buyer or rider (own, OPEN) / admin/support | `replySupportCase` | Author and case scope the Idempotency-Key. An authorized replay after closure adds no message. |
| `support-update` | PATCH | `/support/:id` | `packages/modules/support/src/routes.ts` | admin/support | `updateSupportCase` | status/intent; CLOSED terminal |
| `supplier-replenishments-list` | GET | `/supplier/replenishments` | `packages/modules/supplier/src/routes.ts` | partner/admin | `listReplenishments` | filters storeId/status |
| `supplier-replenishments-create` | POST | `/supplier/replenishments` | `packages/modules/supplier/src/routes.ts` | partner/admin | `createReplenishment` | raises a reorder request |
| `supplier-receipts-create` | POST | `/supplier/receipts` | `packages/modules/supplier/src/routes.ts` | authenticated; intended store-scoped access is tracked separately in #124 / PR #125 | `receiveReplenishment` | body `receiptId` or `Idempotency-Key` header; cumulative PENDING+COMMITTED quantity claim + PG row lock; durable stock-operation replay; no StockSlot for cuisine stores |
| `ads-campaigns-list` | GET | `/ads/campaigns` | `packages/modules/ads/src/routes.ts` | partner/admin | `listAdCampaigns` | filters storeId/status |
| `ads-campaigns-create` | POST | `/ads/campaigns` | `packages/modules/ads/src/routes.ts` | partner/admin | `createAdCampaign` | integer paisa bid (ADR-005) |
| `ads-campaigns-status` | PATCH | `/ads/campaigns/:id` | `packages/modules/ads/src/routes.ts` | partner/admin | `setAdCampaignStatus` | DRAFT/ACTIVE/PAUSED |
| `ads-events-ingest` | POST | `/ads/events` | `packages/modules/ads/src/routes.ts` | buyer | `ingestAdEvent` | impression/click → `ads:*` analytics topic; fire-and-forget |
| `ads-rank` | GET | `/ads/rank` | `packages/modules/ads/src/routes.ts` | buyer/admin; entitled partner | `rankAdCampaigns` | relevance-capped; bid-only when Redis is down |

---

## Domain: Notifications (durable)

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `notification-list` | GET | `/notifications` | `packages/modules/notification/src/routes.ts` | JWT | `listNotifications` | Own inbox; admin/support global; `?limit=` + Stage 34 `?unreadOnly=` + Stage 53 `?type=` |
| `notification-delete` | DELETE | `/notifications/:id` | `packages/modules/notification/src/routes.ts` | JWT owner | `deleteNotification` | Stage 59 hard-delete |
| `notification-clear-all` | DELETE | `/notifications` | `packages/modules/notification/src/routes.ts` | JWT | `clearAllNotifications` | Stage 65 clear inbox |
| `notification-unread` | PATCH | `/notifications/:id/unread` | `packages/modules/notification/src/routes.ts` | JWT owner | `markNotificationUnread` | Stage 60 reverse read |
| `notification-unread` | GET | `/notifications/unread-count` | `packages/modules/notification/src/routes.ts` | JWT | `getNotificationUnreadCount` | Stage 21 unread count |
| `notification-read-all` | POST | `/notifications/read-all` | `packages/modules/notification/src/routes.ts` | JWT | `markAllNotificationsRead` | Stage 21 mark all read |
| `notification-get` | GET | `/notifications/:id` | `packages/modules/notification/src/routes.ts` | JWT | `getNotification` | Owner or admin/support |
| `notification-read` | PATCH | `/notifications/:id/read` | `packages/modules/notification/src/routes.ts` | JWT owner | `markNotificationRead` | Mark read |
| `notification-device` | PUT | `/notifications/devices` | `packages/modules/notification/src/routes.ts` | JWT | `registerDeviceToken` | device-token registry; per-user latest wins |
| `notification-device-del` | DELETE | `/notifications/devices` | `packages/modules/notification/src/routes.ts` | JWT | `unregisterDeviceToken` | caller-scoped token removal (logout/account switch) |
| `notification-prefs-get` | GET | `/notifications/preferences` | `packages/modules/notification/src/routes.ts` | JWT | `getNotificationPreferences` | channel toggles + quiet hours |
| `notification-prefs-put` | PUT | `/notifications/preferences` | `packages/modules/notification/src/routes.ts` | JWT | `updateNotificationPreferences` | update prefs; applied before fan-out |

Writers: monolith `onStatusChange` → Prisma `Notification` + Redis `ws:broadcast` (`user:{buyerId}`).

---

## Domain: Payout settlement (C1/C2)

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `payouts-weekly` | POST | `/payouts/weekly` | `packages/modules/payout-settlement/src/routes.ts` | admin | `calculateWeeklySettlements` | C1.2 weekly batch; fails closed with `409 RIDER_RATE_CARD_NOT_CONFIGURED` when the selected week includes delivered rider assignments and no approved rate card exists; no partial rider or partner settlement writes. Partner leg: 15% of food gross; existing READY/PAYOUT_CREATED snapshots are not overwritten. |
| `payouts-earnings` | GET | `/payouts/earnings/me` | `packages/modules/payout-settlement/src/routes.ts` | rider/partner | `myEarnings` | C1.4 read-only accrual: current week, last settled week, pending payout total |
| `payouts-list` | GET | `/payouts/settlements` | `packages/modules/payout-settlement/src/routes.ts` | self; admin/support w/ query | `listSettlementsForPayee` | C1.3 payee-scoped statement with order count and minimal linked payout status/reference; no account snapshot or failure reason |
| `payouts-create` | POST | `/payouts/payout` | `packages/modules/payout-settlement/src/routes.ts` | admin | `createPayout` | C1.6 idempotent ledger-only create; rejects client-supplied destination; row remains PENDING; no PSP dependency; settlement → PAYOUT_CREATED (ledger state only) |
| `payouts-clawback-create` | POST | `/payouts/clawbacks` | `packages/modules/payout-settlement/src/routes.ts` | admin | `createClawback` | C1.5 PENDING clawback; original payout immutable |
| `payouts-clawback-apply` | POST | `/payouts/clawbacks/:id/apply` | `packages/modules/payout-settlement/src/routes.ts` | admin | `applyClawback` | C1.5 decrement next payout; APPLIED; 409 non-PENDING / exceeds amount |
| `payouts-financial` | POST | `/payouts/financial-settlement` | `packages/modules/payout-settlement/src/routes.ts` | admin | `ingestFinancialSettlement` | C2.1 PSP report vs CONFIRMED internal (day+provider); MATCHED / PENDING_REVIEW ≤₹1 / MISMATCH_OVER/UNDER |
| `payouts-mismatches` | GET | `/payouts/mismatches` | `packages/modules/payout-settlement/src/routes.ts` | admin/support | `listReconciliationMismatches` | C2.2 mismatches + reviews, newest first |
| `ai-costs` | GET | `/ai/costs` | `apps/backend/monolith/src/server.ts` | admin | `getAiCosts` | D2 in-memory per-feature spend snapshot (onCall hook); resets on restart |
| `ai-suggest` | POST | `/ai/suggest` | `apps/backend/monolith/src/ai-routes.ts` | None (rate-limited) | `aiSuggest` | Smart search: store-scoped hits + summary; LLM feature `search` when `LLM_ENABLED=1`, else deterministic intent summary |
| `ai-voice-intent` | POST | `/ai/voice-intent` | `apps/backend/monolith/src/ai-routes.ts` | None (rate-limited) | `aiVoiceIntent` | Transcript → {search, shopping-list, unsupported}; LLM feature `voice` refined, deterministic parse is fallback |
| `assistant-plan` | POST | `/assistant/plan` | `apps/backend/monolith/src/ai-routes.ts` | JWT | `assistantPlan` | Basket plan; LLM feature `assistant` (budget/veg enforced) with deterministic greedy fallback; `stages` + `abortedStage` |
| `spark-ask` | POST | `/spark/ask` | `apps/backend/monolith/src/spark-routes.ts` | partner/manager (own store); admin/support (kitchen 403) | `sparkAsk` | grounded console assistant: deterministic answers over the Owner's-Hub report + rating aggregate + window bestseller (`topProducts`); LLM feature `assistant` gloss when enabled, deterministic stands on degrade |

### Zomato Restaurant Partner parity routes (2026-10)

| ID | Method | Route | Source | Auth | OpenAPI | Behaviors |
| --- | --- | --- | --- | --- | --- | --- |
| `order-cooking-instructions` | PATCH | `/orders/:id/cooking-instructions` | `packages/modules/order/src/routes.ts` | kitchen/partner/manager/admin (merchant) | `updateCookingInstructions` | `{ cookingInstructions?, noCutlery? }` before PREPARING completes; 403 elsewhere |
| `store-categories-list` | GET | `/stores/:storeId/categories` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `listCategoryConfigs` | Category configs: timings `[{days,start,end}]`, `listed`, `sortOrder` |
| `store-category-upsert` | PUT | `/stores/:storeId/categories/:name` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `upsertCategoryConfig` | `listed?: boolean`; `sortOrder?: integer` (-10000..10000); `timings?` |
| `store-rush-hour` | PATCH | `/stores/:storeId/rush-hour` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `updateRushHour` | `{ rushHourActive?: boolean, rushHourExtraMinutes?: integer (0..180) }`; invalid JSON types rejected |
| `product-variant-add` | POST | `/stores/:storeId/products/:productId/variants` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `addProductVariant` | Sibling Product row sharing `variantGroupId` |
| `store-addons-list` | GET | `/stores/:storeId/addons` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin; buyer/support read (active only) | `listStoreAddons` | The store's add-on groups (menu screen "Add-ons" tab); buyers/support see active only |
| `product-addons-list` | GET | `/stores/:storeId/products/:productId/addons` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin; buyer/support read (active only) | `listAddons` | Dish add-ons for one product; buyer picker uses this to show chips |
| `product-addon-create` | POST | `/stores/:storeId/products/:productId/addons` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `createAddon` | `{ name, pricePaisa ≥ 0 }` int paisa |
| `addon-update` | PATCH | `/addons/:id` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `updateAddon` | `{ name?, pricePaisa?, active?: boolean }`; strict boolean type |
| `addon-delete` | DELETE | `/addons/:id` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `deleteAddon` | Remove add-on |
| `store-staff-list` | GET | `/stores/:storeId/staff` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `listStaff` | Roster with active state and nullable existing-user link; not proof that invitations/login are provisioned |
| `store-staff-add` | POST | `/stores/:storeId/staff` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `addStaff` | Creates roster-only record; partner/manager default to kitchen; role/account linking admin-only; no login or invitation |
| `store-staff-update` | PATCH | `/stores/:storeId/staff/:staffId` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `updateStaff` | Partner/manager may deactivate; only admin can reactivate or change role/account mapping |
| `store-staff-remove` | DELETE | `/stores/:storeId/staff/:staffId` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `removeStaff` | Remove staff |
| `store-leaves-list` | GET | `/stores/:storeId/leaves` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `listLeaves` | Planned closures |
| `store-leave-create` | POST | `/stores/:storeId/leaves` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `createLeave` | `{ label, startDate, endDate, reason? }` |
| `store-leave-delete` | DELETE | `/stores/:storeId/leaves/:leaveId` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `deleteLeave` | Cancel scheduled closure |
| `store-metrics` | GET | `/stores/:storeId/metrics` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin/support | `getStoreMetrics` | `?days=1-30`: AOV, bad orders, dish trends, customer funnel |
| `store-outlet-info` | PATCH | `/stores/:storeId/outlet-info` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `updateOutletInfo` | `{ fssaiNumber?, bankDetails?, name?, location? }` |
| `store-support-cases-list` | GET | `/stores/:storeId/support-cases` | `packages/modules/catalog/src/routes.ts` | partner/manager (own) + admin | `listStoreSupportCases` | Zomato help centre: case threads with messages |
| `store-support-case-create` | POST | `/stores/:storeId/support-cases` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `createStoreSupportCase` | `{ subject, message? }` → 201 OPEN case; first message stored as SupportCaseMessage. An optional `Idempotency-Key` is scoped to store and actor. The same payload returns 200 and a different payload returns 409. |
| `store-support-case-get` | GET | `/stores/:storeId/support-cases/:id` | `packages/modules/catalog/src/routes.ts` | admin/support or owner/active manager of the store on the case | `getStoreSupportCase` | Returns the case with messages |
| `store-support-case-delete` | DELETE | `/stores/:storeId/support-cases/:id` | `packages/modules/catalog/src/routes.ts` | admin/support or owner/active manager of the store on the case | `deleteStoreSupportCase` | Deletes messages with the case. Refund history blocks deletion with 409 `SUPPORT_CASE_REFUND_HISTORY` |
| `store-support-case-update` | PATCH | `/stores/:storeId/support-cases/:id` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `patchStoreSupportCase` | Status limited to `OPEN\|RESOLVED\|CLOSED` |
| `store-support-case-reply` | POST | `/stores/:storeId/support-cases/:id/messages` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin/support | `replyStoreSupportCase` | `{ body \| message }` appends a SupportCaseMessage (`authorId` = `sub`). Optional `Idempotency-Key` (case+author scoped): same payload → 200 replay, different payload → 409 |
| `store-category-config` | PUT | `/stores/:storeId/categories/:name` | `packages/modules/catalog/src/routes.ts` | partner/manager/admin | `upsertCategoryConfig` | `{ listed?: boolean, sortOrder?: integer (-10000..10000), timings? }` upsert |
| `support-case-create` | POST | `/support` | `packages/modules/support/src/routes.ts` | buyer/rider | `createCase` | `{ subject, message, orderId? }`; attribution bound to the token; a linked order must be the buyer's own or the rider's current assignment, else the same non-disclosing 403 |
| `support-case-timeline` | GET | `/support/:id/timeline` | `packages/modules/support/src/routes.ts` | owner buyer/rider + admin/support | `getCaseTimeline` | Case messages + order event trail; the linked order is re-authorized on every read and its events are omitted on denial |

---

## Exact paths not exposed by the current HTTP contract

The following are **exact path forms that are not mounted**. This is not a claim that the corresponding business capability is absent. Use the routes listed in this matrix and `docs/openapi.yml` for the supported paths.

| Exact path or pattern | Current contract clarification |
| --- | --- |
| `/v1/*` | No versioned prefix is mounted; current routes use root-level paths. |
| `/catalog` (generic root) | No generic `GET /catalog` root is defined. Catalog routes include `/catalog/search`, `/stores` and store-scoped routes. |
| `/search` (generic root) | No generic root search path; use the documented `/catalog/search` route. |
| `/users` | No general users collection API; the current self-profile surface is `/me` (plus documented auth/account routes). |
| `/picker`, `/logistics` | No separate root-level prefixes; picker actions and delivery operations are represented by documented order, dark-store and dispatch routes. |

**Important correction:** `/cart`, `/favorites`, `/dispatch`, and `/auth/refresh` are mounted and documented. Do not treat them as out of contract. Likewise, the `/orders`, `/payments`, `/inventory`, `/supplier`, `/ads`, `/notifications`, `/compliance`, `/payouts`, `/returns`, `/support`, `/map-match`, `/darkstore`, `/config`, `/webhooks`, `/moderation`, and `/images` mounts are part of the current composition-root source.

External push providers are server-side integrations, not public provider-management REST routes. The WebSocket control plane is separate: `apps/backend/ws-gateway` listens on `:3001` and is not part of this HTTP OpenAPI contract.

WebSocket gateway clients connect with `?token=` (JWT, `sub` = identity); topic/channel authorization remains defined by the gateway implementation.

---

## Error contract (all domains)

| Shape | Status usage |
| --- | --- |
| `{ "error": { "code", "message", "details?" } }` | 400, 401, 403, 404, 500 |

| Code | Typical status |
| --- | --- |
| `VALIDATION_ERROR` | 400 |
| `UNAUTHORIZED` | 401 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `CONFLICT` | 409 |
| `RATE_LIMITED` | 429 |
| `INTERNAL_ERROR` | 500 |

Domain codes (`NOT_SERVICEABLE`, `STORE_CLOSED`, `INSUFFICIENT_STOCK`, `REFUND_FAILED`, `SPEED_ANOMALY`, `OUT_OF_BOUNDS`, …) are documented per route in [API.md](./API.md).

Full recovery tables: [API.md § Error Handling](./API.md#14-error-handling).

---

## CI / Local Check

```bash
# Contract sync: OpenAPI paths/operationIds vs route sources + matrix IDs
pnpm run check:api-contract

# Broader docs hygiene (links, fences, etc.)
bash docs/scripts/check-docs.sh
```

`check:api-contract` verifies:

1. Every OpenAPI path+method has a corresponding Express mount/route marker in source
2. Every matrix route ID maps to an OpenAPI `operationId`
3. No OpenAPI path uses the unimplemented `/v1/` prefix

Optional future gates (not automated yet): PACT consumer files, latency SLOs, deploy-time route probes.

---

## Notes column / lifecycle (when used)

| Value | Meaning |
| --- | --- |
| — | Active Stage 1 |
| **Planned** | Documented in roadmap only; not in OpenAPI |
| **Deprecated: YYYY-MM-DD** | Still served; removal date set |
| **Removed** | Deleted from source; retained 90 days for migration notes |

Deprecation policy (planned multi-version): [API_VERSIONING.md](./API_VERSIONING.md). Stage 1 has no header versioning.


**Grocery floor ownership:** A picklist write is not authorized by a matching store token alone. Only the picker recorded on the claimed order may write picked quantities or perform substitutions; partner/manager consoles are read-only for floor work. Packers may seal only a picker-claimed task and cannot write picklist lines. See `docs/AUTHORIZATION.md`.
