# API Contract Matrix

**Last Updated:** 2026-07-20

Machine-checked contract matrix of all **P0/P1 backend route markers**. Every entry below is verified by
`pnpm eco contract-matrix` against source code — if it's not in this matrix, it's not on the critical path.

## Legend

| Column        | Meaning                                                        |
| ------------- | -------------------------------------------------------------- |
| **ID**        | Unique route identifier (used in metrics, tracing, and alerts) |
| **Source**    | `apps/backend/<service>/src/server.ts` line reference          |
| **Behaviors** | What this route does                                           |
| **PACT**      | Consumer-driven contract file in `packages/api/__pacts__/`     |
| **Notes**     | Deprecation plan, design status, or migration notes            |

> **Idempotency:** GET/DELETE endpoints are inherently idempotent (✅). POST/PATCH endpoints that create or update resources support `X-Idempotency-Key` (🔑). Action endpoints (e.g., force-assign, surge-flag) are NOT idempotent (❌).

---

## Domain: Core Order Fulfilment

### Payment Service (:3004)

| ID                 | Method | Route               | Source                       | Behaviors                                                                                                         | PACT                    | Notes |
| ------------------ | ------ | ------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------- | ----- |
| `payment-webhook`  | POST   | `/webhook/razorpay` | `payment-rs/src/handlers.rs` | Verify HMAC signature, dedup via `ProcessedWebhook`, update `Transaction` state, emit Redpanda `payment.captured` | `payment-razorpay.json` | —     |
| `payment-initiate` | POST   | `/initiate`         | `payment-rs/src/handlers.rs` | Create checkout session, return Razorpay order ID, idempotency via `idempotencyKey`                               | —                       | —     |
| `payment-checkout` | POST   | `/checkout`         | `payment-rs/src/handlers.rs` | Full checkout flow: validate cart, create order, initiate payment                                                 | —                       | —     |
| `payment-status`   | GET    | `/status/:orderId`  | `payment-rs/src/handlers.rs` | Return transaction status for order                                                                               | —                       | —     |
| `payment-refund`   | POST   | `/refund`           | `payment-rs/src/handlers.rs` | Process refund via PSP, log to `ReconciliationLog`                                                                | —                       | —     |
| `dispute-list`     | GET    | `/v1/disputes`      | `payment-rs/src/handlers.rs` | List disputes with status filter, paginated                                                                       | —                       | —     |
| `dispute-get`      | GET    | `/v1/disputes/:id`  | `payment-rs/src/handlers.rs` | Get single dispute with evidence timeline                                                                          | —                       | —     |
| `dispute-evidence` | POST   | `/v1/disputes/:id/evidence` | `payment-rs/src/handlers.rs` | Submit evidence for dispute (delivery proof, GPS trail, comms)                                                     | —                       | —     |

### Order Service (:3002)

| ID                 | Method | Route             | Source                | Behaviors                                                                               | PACT                                                            | Notes |
| ------------------ | ------ | ----------------- | --------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----- |
| `order-create`     | POST   | `/`               | `order/src/server.ts` | Validate items, check inventory, create order (CREATED) with `order_events` OrderEvent trail | `buyer-order.json`                                              | —     |
| `order-status`     | PATCH  | `/:id/status`     | `order/src/server.ts` | State machine transition with validation via `@faltu/order-state-machine`               | `partner-order.json`, `picker-order.json`, `kitchen-order.json` | —     |
| `order-history`    | GET    | `/:id/history`    | `order/src/server.ts` | Return append-only OrderEvent log for order                                                  | `buyer-order.json`                                              | —     |
| `order-list-store` | GET    | `/store/:storeId` | `order/src/server.ts` | List orders by store with status filter                                                 | —                                                               | —     |
| `order-list-user`  | GET    | `/user/:userId`   | `order/src/server.ts` | List orders by user (paginated)                                                         | —                                                               | —     |
| `order-detail`     | GET    | `/:id`            | `order/src/server.ts` | Full order detail with items, status, timestamps                                        | `support-order.json`, `analytics-order.json`                    | —     |

### Dispatch Service (:3007)

| ID                      | Method   | Route           | Source                    | Behaviors                                                      | PACT                            | Notes |
| ----------------------- | -------- | --------------- | ------------------------- | -------------------------------------------------------------- | ------------------------------- | ----- |
| `dispatch-accept`       | PATCH    | `/accept`       | `dispatch-go/cmd/main.go` | Rider accepts dispatch, `trySetRiderBusy()` atomic TOCTOU-safe | `delivery-dispatch.json`        | —     |
| `dispatch-reject`       | PATCH    | `/reject`       | `dispatch-go/cmd/main.go` | Rider rejects, re-queue order for next tick                    | `delivery-dispatch-reject.json` | —     |
| `dispatch-force-assign`  | POST     | `/force-assign`  | `dispatch-go/cmd/main.go` | Admin override: assign specific rider to order                 | `admin-dispatch.json`           | —     |
| `dispatch-override-zone` | POST     | `/override-zone` | `dispatch-go/cmd/main.go` | Admin override for dispatch zone boundaries (rider congestion)  | —                               | —     |
| `dispatch-surge-flag`    | POST     | `/surge-flag`    | `dispatch-go/cmd/main.go` | Manual surge flag override for a geographic zone                | —                               | —     |
| `dispatch-tick`          | internal | N/A (cron)       | `dispatch-go/cmd/main.go` | 30s tick: batch unassigned orders → Logistics batch-match      | —                               | —     |

### Logistics Service (:3003)

| ID                      | Method | Route          | Source                     | Behaviors                                              | PACT                      | Notes |
| ----------------------- | ------ | -------------- | -------------------------- | ------------------------------------------------------ | ------------------------- | ----- |
| `logistics-eta`         | GET    | `/eta`         | `logistics-go/cmd/main.go` | WeightedEnsemble ETA: historical + live + fallback     | `dispatch-logistics.json` | —     |
| `logistics-batch-match` | POST   | `/batch-match` | `logistics-go/cmd/main.go` | Score + assign riders to Batch                         | —                         | —     |

### Inventory Service (:3012)

| ID                  | Method | Route      | Source                    | Behaviors                                            | PACT                    | Notes |
| ------------------- | ------ | ---------- | ------------------------- | ---------------------------------------------------- | ----------------------- | ----- |
| `inventory-pick`    | POST   | `/pick`    | `inventory/src/server.ts` | Atomic DECR on Redis stock slot, rollback on failure | `order-inventory.json`  | —     |
| `inventory-stock`   | GET    | `/stock`   | `inventory/src/server.ts` | Current stock levels for store+product               | `order-inventory.json`  | —     |
| `inventory-adjust`  | PATCH  | `/adjust`  | `inventory/src/server.ts` | Manual stock adjustment (admin/picker)               | `picker-inventory.json` | —     |
| `inventory-reserve` | POST   | `/reserve` | `inventory/src/server.ts` | TTL-based soft reservation for cart checkout         | —                       | —     |

### Picker Service (:3011)

| ID                | Method | Route                | Source                 | Behaviors                                              | PACT                   | Notes |
| ----------------- | ------ | -------------------- | ---------------------- | ------------------------------------------------------ | ---------------------- | ----- |
| `picker-picklist` | GET    | `/picklist/:orderId` | `picker/src/server.ts` | Generate zone-sorted picklist for order                | `picker-picklist.json` | —     |
| `picker-assign`   | POST   | `/assign`            | `picker/src/server.ts` | Assign picker to picklist, acquire zone lock via Redis | —                      | —     |
| `picker-status`   | PATCH  | `/status`            | `picker/src/server.ts` | Update picker state: idle → picking → packed → break   | —                      | —     |

### Payout Service (:3008)

| ID                       | Method | Route              | Source                 | Behaviors                       | PACT                   | Notes |
| ------------------------ | ------ | ------------------ | ---------------------- | ------------------------------- | ---------------------- | ----- |
| `payout-rider`           | GET    | `/rider/:id`       | `payout/src/server.ts` | Rider earnings summary          | `delivery-payout.json` | —     |
| `payout-partner`         | GET    | `/partner/:id`     | `payout/src/server.ts` | Partner earnings summary        | `partner-payout.json`  | —     |
| `payout-settlements-run` | POST   | `/settlements/run` | `payout/src/server.ts` | Trigger weekly batch settlement | —                      | —     |

### Notification Service (:3005)

| ID                         | Method | Route                  | Source                       | Behaviors                                             | PACT | Notes |
| -------------------------- | ------ | ---------------------- | ---------------------------- | ----------------------------------------------------- | ---- | ----- |
| `notification-send`        | POST   | `/send`                | `notification/src/server.ts` | Queue notification via Redpanda, best-effort delivery | —    | —     |
| `notification-preferences` | GET    | `/preferences/:userId` | `notification/src/server.ts` | User notification channel preferences                 | —    | —     |
| `notification-broadcast`   | POST   | `/broadcast`           | `notification/src/server.ts` | Broadcast notification to all users (admin only)      | —    | —     |

### Location Ingestion (:3013)

| ID                 | Method | Route      | Source                   | Behaviors                                           | PACT | Notes |
| ------------------ | ------ | ---------- | ------------------------ | --------------------------------------------------- | ---- | ----- |
| `location-ingest`    | PATCH  | `/ingest`  | `location/src/server.ts` | Update rider GPS location (rate-limited to 1/5s per rider, H3 res 12) | `delivery-logistics.json` | Gateway rewrites `/v1/logistics/location` → `:3013` |
| `location-nearest`   | GET    | `/nearest` | `location/src/server.ts` | H3 kRing nearest-rider query                                           | —                         | —     |
| `location-history`   | POST   | `/ingest/batch` | `location/src/server.ts` | Batch GPS write to ScyllaDB, rate-limited per rider               | —                         | —     |

### Delivery Matching (:3017)

| ID               | Method | Route    | Source                   | Behaviors                                              | PACT                     | Notes |
| ---------------- | ------ | -------- | ------------------------ | ------------------------------------------------------ | ------------------------ | ----- |
| `matching-score` | GET    | `/score` | `matching/src/server.ts` | Multi-factor rider score: distance, ETA, rating, surge | `dispatch-matching.json` | —     |

### Fraud Detection (:3023)

| ID                    | Method | Route            | Source                | Behaviors                                                                       | PACT               | Notes |
| --------------------- | ------ | ---------------- | --------------------- | ------------------------------------------------------------------------------- | ------------------ | ----- |
| `fraud-score-order`   | POST   | `/score/order`   | `fraud/src/server.ts` | Run Tiers 1+2 scoring: velocity rules, XGBoost, LSTM, Isolation Forest          | —                  | —     |
| `fraud-score-payment` | POST   | `/score/payment` | `fraud/src/server.ts` | Score payment before PSP call: device fingerprint, amount velocity, geo-anomaly | —                  | —     |
| `fraud-flags`         | GET    | `/flags`         | `fraud/src/server.ts` | List open fraud flags for review dashboard                                      | `admin-fraud.json` | —     |
| `fraud-review`        | POST   | `/review`        | `fraud/src/server.ts` | Submit manual review verdict (confirmed/dismissed)                              | —                  | —     |

### State Machine (:3024)

| ID                       | Method | Route       | Source                        | Behaviors                                                                  | PACT | Notes |
| ------------------------ | ------ | ----------- | ----------------------------- | -------------------------------------------------------------------------- | ---- | ----- |
| `state-machine-validate` | POST   | `/validate` | `state-machine/src/server.ts` | Validate state transition against directed graph                           | —    | —     |
| `state-machine-graph`    | GET    | `/graph`    | `state-machine/src/server.ts` | Return directed state graph definition: vertices, edges, valid transitions | —    | —     |

---

## Domain: Discovery

### Catalog Service (:3001)

| ID                       | Method | Route                        | Source                  | Behaviors                                                 | PACT                                         | Notes |
| ------------------------ | ------ | ---------------------------- | ----------------------- | --------------------------------------------------------- | -------------------------------------------- | ----- |
| `catalog-products-store` | GET    | `/stores/:vendorId/products` | `catalog/src/server.ts` | Hyperlocal product list with stock metadata               | `buyer-catalog.json`, `partner-catalog.json` | —     |
| `catalog-product-create` | POST   | `/products`                  | `catalog/src/server.ts` | Create product (partner/manager)                          | `partner-catalog-create.json`                | —     |
| `catalog-product-update` | PATCH  | `/products/:id`              | `catalog/src/server.ts` | Update product name, description, price, category, images | —                                            | —     |
| `catalog-stores`         | GET    | `/stores`                    | `catalog/src/server.ts` | List stores near location                                 | —                                            | —     |

### Search Service (:3010)

| ID                 | Method | Route        | Source                 | Behaviors                                                          | PACT | Notes |
| ------------------ | ------ | ------------ | ---------------------- | ------------------------------------------------------------------ | ---- | ----- |
| `search-products`  | GET    | `/products`  | `search/src/server.ts` | Full-text + geo + semantic hybrid search (RRF k=60)                | —    | —     |
| `search-stores`    | GET    | `/stores`    | `search/src/server.ts` | Store search with typo tolerance, geo-filtering, relevance ranking | —    | —     |
| `search-embedding` | POST   | `/embedding` | `search/src/server.ts` | Generate Qwen2 embedding for given text                            | —    | —     |
| `search-suggest`   | GET    | `/suggest`   | `search/src/server.ts` | Type-ahead suggestions (prefix match)                              | —    | —     |

### Serviceability (:3018)

| ID                      | Method | Route     | Source                         | Behaviors                                             | PACT                        | Notes |
| ----------------------- | ------ | --------- | ------------------------------ | ----------------------------------------------------- | --------------------------- | ----- |
| `serviceability-stores` | GET    | `/stores` | `serviceability/src/server.ts` | Which stores can serve given lat/lng via O(1) GeoHash | `buyer-serviceability.json` | —     |
| `serviceability-rider`  | GET    | `/rider`  | `serviceability/src/server.ts` | Which riders available in area                        | —                           | —     |

### User Service (:3014)

| ID               | Method | Route            | Source               | Behaviors                                                      | PACT                | Notes |
| ---------------- | ------ | ---------------- | -------------------- | -------------------------------------------------------------- | ------------------- | ----- |
| `user-profile`   | GET    | `/:id`           | `user/src/server.ts` | User profile: name, phone, role, saved addresses with geo tags | `support-user.json` | —     |
| `user-create`    | POST   | `/`              | `user/src/server.ts` | Create user (Firebase Auth + PostgreSQL profile)               | —                   | —     |
| `user-addresses` | GET    | `/:id/addresses` | `user/src/server.ts` | User's saved addresses with geo coordinates                    | —                   | —     |

### Cart Service (:3019)

| ID              | Method | Route        | Source               | Behaviors                                   | PACT              | Notes |
| --------------- | ------ | ------------ | -------------------- | ------------------------------------------- | ----------------- | ----- |
| `cart-items`    | POST   | `/items`     | `cart/src/server.ts` | Add item to cart with stock validation      | `buyer-cart.json` | —     |
| `cart-get`      | GET    | `/`          | `cart/src/server.ts` | Get current cart (Redis hot path)           | —                 | —     |
| `cart-checkout` | POST   | `/checkout`  | `cart/src/server.ts` | Lock cart, validate inventory, create order | —                 | —     |
| `cart-remove`   | DELETE | `/items/:id` | `cart/src/server.ts` | Remove item from cart                       | —                 | —     |

### Recommendations (:3020)

| ID                 | Method | Route     | Source                          | Behaviors                                    | PACT                         | Notes |
| ------------------ | ------ | --------- | ------------------------------- | -------------------------------------------- | ---------------------------- | ----- |
| `recommend-home`   | GET    | `/`       | `recommendations/src/server.ts` | Personalized store/item ranking for homepage | `buyer-recommendations.json` | —     |
| `recommend-search` | GET    | `/search` | `recommendations/src/server.ts` | Re-rank search results by user preference    | —                            | —     |

### Dynamic Pricing (:3015)

| ID                  | Method | Route        | Source                  | Behaviors                                    | PACT | Notes |
| ------------------- | ------ | ------------ | ----------------------- | -------------------------------------------- | ---- | ----- |
| `pricing-surge`     | GET    | `/surge`     | `pricing/src/server.ts` | Current surge multiplier per zone            | —    | —     |
| `pricing-calculate` | POST   | `/calculate` | `pricing/src/server.ts` | Calculate delivery fee with surge + distance | —    | —     |

### Ratings (:3016)

| ID               | Method | Route             | Source                  | Behaviors                                    | PACT | Notes |
| ---------------- | ------ | ----------------- | ----------------------- | -------------------------------------------- | ---- | ----- |
| `ratings-submit` | POST   | `/`               | `ratings/src/server.ts` | Submit rating + review (append-only)         | —    | —     |
| `ratings-store`  | GET    | `/store/:storeId` | `ratings/src/server.ts` | Store rating with decay-weighted aggregation | —    | —     |
| `ratings-rider`  | GET    | `/rider/:riderId` | `ratings/src/server.ts` | Rider rating                                 | —    | —     |

### Analytics (:3006)

| ID                         | Method | Route             | Source                    | Behaviors                              | PACT                                               | Notes |
| -------------------------- | ------ | ----------------- | ------------------------- | -------------------------------------- | -------------------------------------------------- | ----- |
| `analytics-dashboard`      | GET    | `/dashboard`      | `analytics/src/server.ts` | GMV, order counts, fulfillment metrics | `partner-analytics.json`, `manager-analytics.json` | —     |
| `analytics-cost-dashboard` | GET    | `/cost-dashboard` | `analytics/src/server.ts` | Infrastructure cost breakdown          | `admin-cost.json`                                  | —     |
| `analytics-order-stats`    | GET    | `/order-stats`    | `analytics/src/server.ts` | Order stats for Order service          | `analytics-order.json`                             | —     |

### Support Service (:3009)

| ID                      | Method | Route      | Source                  | Behaviors                                  | PACT                   | Notes |
| ----------------------- | ------ | ---------- | ----------------------- | ------------------------------------------ | ---------------------- | ----- |
| `support-tickets`       | GET    | `/tickets` | `support/src/server.ts` | List support tickets (paginated, filtered) | `support-tickets.json` | —     |
| `support-ticket-create` | POST   | `/tickets` | `support/src/server.ts` | Create support ticket                      | —                      | —     |
| `support-config`        | GET    | `/config`  | `support/src/server.ts` | System config key-value (admin only)       | `admin-config.json`    | —     |

---

## Domain: Ecosystem

### B2B Supply Chain (:3021)

| ID                 | Method | Route        | Source              | Behaviors                             | PACT | Notes |
| ------------------ | ------ | ------------ | ------------------- | ------------------------------------- | ---- | ----- |
| `b2b-order-create` | POST   | `/orders`    | `b2b/src/server.ts` | Create B2B supply order               | —    | —     |
| `b2b-order-list`   | GET    | `/orders`    | `b2b/src/server.ts` | B2B order list for restaurant         | —    | —     |
| `b2b-catalog`      | GET    | `/catalog`   | `b2b/src/server.ts` | B2B SKU catalog with supplier pricing | —    | —     |
| `b2b-inventory`         | GET    | `/inventory` | `b2b/src/server.ts` | Restaurant B2B inventory levels                              | —    | —     |
| `b2b-inventory-update`  | PATCH  | `/inventory` | `b2b/src/server.ts` | Batch stock update: array of {sku_id, quantity, batch_number?}; returns {updated, failed} | —    | —     |

### Quick Commerce (:3022)

| ID                  | Method | Route       | Source               | Behaviors                                                      | PACT | Notes |
| ------------------- | ------ | ----------- | -------------------- | -------------------------------------------------------------- | ---- | ----- |
| `qcom-order-create` | POST   | `/orders`   | `qcom/src/server.ts` | Quick commerce order (separate picker pool + dark-store fleet) | —    | —     |
| `qcom-products`     | GET    | `/products` | `qcom/src/server.ts` | Dark-store specific product catalog                            | —    | —     |

### Content Moderation (:3025)

> **Status:** Design proposal — these endpoints are defined for Stage 3. No PACT contracts exist yet. Implementation timeline: Stage 3 (12-18 months).

| ID                        | Method | Route             | Source                     | Behaviors                                                        | PACT | Notes           |
| ------------------------- | ------ | ----------------- | -------------------------- | ---------------------------------------------------------------- | ---- | --------------- |
| `moderation-text`         | POST   | `/moderate/text`  | `moderation/src/server.ts` | Profanity filter, spam detection, PII redaction                  | —    | Design proposal |
| `moderation-image`        | POST   | `/moderate/image` | `moderation/src/server.ts` | NSFW classifier, near-duplicate perceptual hash                  | —    | Design proposal |
| `moderation-policy-check` | POST   | `/policy-check`   | `moderation/src/server.ts` | Category rules: medical claims, alcohol, region-restricted items | —    | Design proposal |

### Promotion Service (:3026)

| ID                     | Method | Route                | Source                       | Behaviors                                              | PACT | Notes |
| ---------------------- | ------ | -------------------- | ---------------------------- | ------------------------------------------------------ | ---- | ----- |
| `promotion-create`     | POST   | `/promotions`        | `promotion/src/server.ts`    | Create promotion with type/value/conditions/dates      | —    | —     |
| `promotion-get`        | GET    | `/promotions/:id`    | `promotion/src/server.ts`    | Get promotion details                                  | —    | —     |
| `promotion-list`       | GET    | `/promotions`        | `promotion/src/server.ts`    | List active promotions for store, cached 60s TTL       | —    | —     |
| `promotion-update`     | PATCH  | `/promotions/:id`    | `promotion/src/server.ts`    | Update promotion name, type, value, dates, stackable flag | —    | —     |
| `promotion-delete`     | DELETE | `/promotions/:id`    | `promotion/src/server.ts`    | Delete promotion (soft-delete)                          | —    | —     |

### State Machine Service (:3024)

| ID                     | Method | Route                | Source                       | Behaviors                                              | PACT | Notes |
| ---------------------- | ------ | -------------------- | ---------------------------- | ------------------------------------------------------ | ---- | ----- |
| `state-machine-validate` | POST   | `/validate`        | `state-machine/src/server.ts` | Validate state transition against directed graph       | —    | —     |
| `state-machine-graph`    | GET    | `/graph`           | `state-machine/src/server.ts` | Return directed state graph definition                 | —    | —     |

---

## Shared Infrastructure

| ID                  | Method | Route      | Source                      | Behaviors                              | PACT                      | Notes |
| ------------------- | ------ | ---------- | --------------------------- | -------------------------------------- | ------------------------- | ----- |
| `health-all`        | GET    | `/health`  | `api-gateway/src/server.ts` | Health check for all upstream services | —                         | —     |
| `config-update`      | PATCH  | `/config`  | `config/src/server.ts`      | Update system configuration (admin only, audit-trailed) | `admin-config.json`       | —     |

---

## CI / Local Check

```bash
pnpm eco contract-matrix
# or
node scripts/api-contract-matrix.js
```

Runs in **`pnpm eco gate`** after build and before AGENTS.md audit. Verifies:

1. Every route in this matrix exists in source code
2. Every PACT contract file has a matching route
3. No route is listed as both active and deprecated

## Contract Verification Gates

| Gate       | Check                                                         | Failure Action         |
| ---------- | ------------------------------------------------------------- | ---------------------- |
| PR merge   | Changed routes match PACT contracts                           | Block merge            |
| Daily      | All P0 routes respond < 200ms p99                             | Page on-call           |
| Weekly     | PACT contract coverage: % of routes covered by consumer tests | Report to #engineering |
| Per-deploy | Route markers in source match this matrix                     | Block deploy           |

---

## Notes Column Guide

See [API_VERSIONING.md](API_VERSIONING.md) for full deprecation lifecycle. Values in the Notes column:

- **—** — Active, in production, supported
- **Design proposal** — Service not yet implemented; endpoints are planned but not deployed
- **Deprecated: YYYY-MM-DD** — Still functional, removal date specified
- **Removed** — Deleted from source, listed here for migration reference only (90-day post-removal)
