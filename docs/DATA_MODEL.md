# Core Data Model

**Last Updated:** 2026-07-24
**Status: Partial**

> **Stage 1 (live engines):** **PostgreSQL** via Prisma (`packages/db/prisma/schema.prisma`) is the source of truth.
> **Redis** is used for rate limiting and WS pub/sub.
> **Not in use on Stage 1:** Redpanda, ScyllaDB, Typesense, OpenSearch, Firestore (as system of record).
> See [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md). Schema models: Store, Product, User, Order, OrderEvent,
> OrderItem, Payment, ProcessedWebhook, DispatchAssignment, StockSlot, Picklist, PicklistItem, Notification.

---

## Engine Responsibilities

```mermaid
graph TB
    subgraph PostgreSQL["PostgreSQL — Source of Truth"]
        O[Orders<br/>Financial Ledger]
        U[Users & Profiles]
        C[Catalog Metadata]
        I[Inventory Snapshots]
    end

    subgraph Redis["Redis — Hot Path"]
        INV[Inventory DECR<br/>µs latency]
        GH[GeoHash Indexes<br/>O(1) serviceability]
        S[Session State]
        RL[Rate Limit Counters]
    end

    subgraph Redpanda["Redpanda — Event Bus"]
        EV[Order Events]
        NV[Notification Events]
        AN[Analytics Events]
        CD[CDC Streams]
    end

    subgraph ScyllaDB["ScyllaDB — Time-Series"]
        GPS[Rider GPS History<br/>30d TTL]
        AE[Analytics Events]
    end

    subgraph Typesense["Typesense — Search"]
        PS[Product Search<br/>< 20ms p99]
    end

    PostgreSQL -->|CDC via Debezium| Redpanda
    Redpanda -->|Sync| Typesense
    Redpanda -->|Write| ScyllaDB
    PostgreSQL -->|Snapshot| Redis
```

| Engine         | Workload                                                                                          | Services                                                                         | Consistency                 |
| -------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------- |
| **PostgreSQL** | Financial ledger, transactions, order state, user profiles, catalog metadata                      | Order, Payment, Payout, Picker, User, Catalog, Cart (cold), B2B, QCom, Support   | Strong (ACID)               |
| **Redis**      | Hot-path state: inventory DECR, sessions, GeoHash indexes, rate-limit counters, surge multipliers | Inventory, Serviceability, Dispatch, Location, User, Cart (hot), Dynamic Pricing | Strong (single-key)         |
| **Redpanda**   | Event bus, CDC, async service communication                                                       | Order, Notification, Analytics, Location, Fraud Detection                        | At-least-once               |
| **ScyllaDB**   | Time-series: rider location history, analytics events                                             | Logistics, Analytics, Location                                                   | Tunable (default: eventual) |
| **Typesense**  | Full-text product/search store search                                                             | Search                                                                           | Eventually consistent       |
| **OpenSearch** | Log analytics, support ticket search                                                              | Support, Content Moderation                                                      | Eventually consistent       |
| **Firestore**  | Client-facing real-time sync (legacy)                                                             | Buyer app, Delivery app                                                          | Eventually consistent       |

---

## Domain: Core Order Fulfilment (PostgreSQL)

### Facility (cross-service)

| Entity | Key Fields | Notes | | `Facility` | `id`, `type` (restaurant_kitchen/cloud_kitchen/micro_kitchen/dark_store/kirana_node/qcom_dark_store), `name`, `location`, `status`, `partnerId`, `deliveryRadius` | Abstract parent — sub-type tables (RestaurantKitchen, DarkStore, KiranaNode etc.) extend via `facilityId` FK with their own per-type columns. `status` drives serviceability. | | `FacilityHour` | `facilityId`, `dayOfWeek`, `openTime`, `closeTime` | Operational hours for dispatch ETA and order throttling. |

### Order Service (:3002) — `@faltu/db/order`

| Entity | Key Fields | Notes | | `Order` | `id`, `status`, `totalAmount` (paisa), `storeId`, `riderId`, `userId`,
`paymentState` | Central entity. Status managed by state machine. | | `OrderItem` | `id`, `orderId`, `productId`,
`quantity` `CHECK (quantity > 0)`, `unitPrice` (paisa) | Snapshot at order time — immutable after creation. `ON DELETE RESTRICT` — cannot delete a product with existing order items. | | `OrderHistory` | `id`,
`orderId`, `fromStatus`, `toStatus`, `actorId`, `reason` | Append-only OrderEvent audit trail. Source of truth for state
transitions. Index: BRIN on `created_at` for time-range scans (append-only, time-ordered). | | `SLATimer` | `id`, `orderId`, `timerType`, `deadline` `INDEX`, `triggeredAt` | Tracks 90s store acceptance, |
delivery deadlines. |

### Payment Service (:3004) — `@faltu/db/payment`

| Entity | Key Fields | Notes | | `Transaction` | `id`, `providerId`, `providerTxId`, `amount` (paisa) `CHECK (amount > 0)`, `status` (PostgreSQL enum),
`idempotencyKey`, `refundedTotal` (paisa?, nullable), `refundStatus` (PostgreSQL enum: NO_REFUND / PARTIAL_REFUND / FULL_REFUND),
`disputeId` (UUID?, nullable), `disputeStatus` (PostgreSQL enum: NO_DISPUTE / DISPUTED / WON / LOST), `chargebackFee` (Paisa, default 0) | State
machine: INITIATED → PENDING → CAPTURED → SETTLED → FAILED/REFUNDED. Partial refunds do not change status from CAPTURED;
only when refundedTotal == amount does status become REFUNDED. `remainingBalance` is computed: amount - refundedTotal. Dispute fields track chargeback lifecycle. | | `ProcessedWebhook` |
`id`, `providerId`, `providerEventId`, `rawPayload`, `status` | Dedup table — `INSERT ON CONFLICT DO NOTHING` | |
`ReconciliationLog` | `id`, `providerId`, `reconciliationDate`, `localCount`, `pspCount`, `mismatches` | Daily diff
against PSP settlement reports. |

### Wallet / Promotional Balance

| Entity | Key Fields | Notes |
|---|---|---|
| `Wallet` | `id` (UUID, PK), `userId` (FK to users), `balance` (paisa), `lifetimeCredit` (paisa), `lifetimeDebit` (paisa), `status` (ACTIVE / FROZEN / CLOSED), `createdAt`, `updatedAt` | Current balance is integer, never negative. |
| `WalletTransaction` | `id` (UUID, PK), `walletId` (FK to wallet), `type` (TOP_UP / PROMO_CREDIT / CASHBACK / PURCHASE / REFUND / EXPIRY), `amount` (paisa, positive = credit, negative = debit), `referenceType` (order_id / promotion_id / refund_id), `referenceId` (UUID), `expiresAt` (timestamptz?, for promotional credits with TTL), `createdAt` | |

**Invariant:** The wallet balance is the net of all wallet_transactions. It can never go negative — enforced by `CHECK (balance >= 0)` on the `Wallet` table and `CHECK (amount != 0)` on `WalletTransaction`. Promotional credits are tracked separately from user top-ups.

### Dispatch Service (:3007) — `@faltu/db/dispatch`

| Entity | Key Fields | Notes | | `Rider` | `id`, `status` (idle/busy/offline), `currentLocation`, `activeOrderId` |
`trySetRiderBusy()` atomic conditional update prevents TOCTOU. | | `DispatchBatch` | `id`, `batchSize`, `vendorId`,
`status` | Max 3 orders, same vendor, 2km spatial constraint. | | `SurgeEvent` | `id`, `sectorKey`, `intensity`,
`triggeredAt` | Sector intensity > 70% (8 orders/sector) triggers alert. |

### Logistics Service (:3003) — `@faltu/db/logistics` (ScyllaDB + Redis)

| Entity | Key Fields | Notes | | `RiderLocation` | `riderId`, `timestamp`, `lat`, `lng`, `h3Index`, `speed`, `heading`, `snappedLat`, `snappedLng`, `mapMatchProvider` | Append-only
time-series in ScyllaDB. TTL: 30 days. Map-matched via Valhalla/OSRM (snappedLat/Lng) or raw GPS fallback. | | `ETACache` | `storeId`, `destinationLatLng`, `eta`, `cachedAt` | Redis.
WeightedEnsemble: historical + live + fallback. `destinationLatLng` is a SHA-256 of `"${lat},${lng}"` used as the cache key. |

### Picker Service (:3011) — `@faltu/db/picker`

| Entity | Key Fields | Notes | | `Picker` | `id`, `status` (idle/picking/packed/break), `storeId`, `zoneId` | State
machine with slot contention via Redis lock per zone. | | `Picklist` | `id`, `orderId`, `pickerId`, `zoneSortedItems`,
`status` | Zoned picklist sorted by store layout. | | `SlotReservation` | `id`, `storeZoneId`, `pickerId`, `expiresAt` |
Redis lock. Prevents two pickers in same zone simultaneously. |

### Inventory Service (:3012) — `@faltu/db/inventory` (PostgreSQL + Redis)

| Entity | Key Fields | Notes | | `StockSlot` | `id`, `storeId`, `productId`, `availableCount`, `reservedCount` | Redis
DECR for hot-path deduction. Periodic PostgreSQL snapshot. `UNIQUE(store_id, product_id)` for UPSERT. | | `SoftReservation` | `id`, `orderId`, `productId`,
`quantity`, `ttl` | TTL-based reservation — auto-released after 60 s timeout. | | `InventoryLedger` | `id`,
`stockSlotId`, `delta`, `reason` (sale/replenishment/expiry/adjustment), `orderId?` | Append-only audit trail.
Every inventory mutation records a ledger entry. | | `ReplenishmentRequest` | `id`, `storeId`,
`productId`, `quantity`, `status` | Lifecycle: PENDING → ORDERED → RECEIVED. |

### Promotion Service (:3026) — `@faltu/db/promotion`

| Entity | Key Fields | Notes | | `Promotion` | `id`, `type` (percent/fixed/buy_x_get_y/free_delivery), `value`, `conditions` (JSONB), `startDate`, `endDate`, `maxRedemptions`, `redemptionCount` | Stackable by type rules. Cached in Redis with 60s TTL. `conditions` JSONB has a GIN index for queries filtering on condition keys. | | `AppliedPromotion` | `id`, `orderId`, `promotionId`, `discountAmount` (paisa), `appliedAt` | Immutable after order placement. `UNIQUE(order_id, promotion_id)` prevents double-apply. |

### Payout Service (:3008) — `@faltu/db/payout`

> **Implemented (2026-08-08):** `PayoutSettlement`, `Payout`, `PayoutClawback`, `FinancialSettlement` in `packages/db/prisma/schema.prisma` (module `@faltu/modules/payout-settlement`). Table sketch below is the original target design — superseded by CONTEXT.md terminology (`Settlement` deprecated).

| Entity | Key Fields | Notes | | `RiderEarning` | `id`, `orderId`, `riderId`, `amount` (paisa), `status` | Upsert on
orderId — idempotent. | | `VendorEarning` | `id`, `orderId`, `vendorId`, `amount` (paisa), `status` | Upsert on orderId
— idempotent. | | `Settlement` | `id`, `batchKey` (YYYY-WW), `entityId`, `amount`, `status` | Weekly batch aggregation.
| | `PayoutClawback` | `id`, `recipientId`, `amount`, `reason`, `status` | Tracks reversals after payout execution — does not modify original payout record |

### Rider Payout Calculation

```
RiderPayout = BaseFare + DistanceBonus + SurgeMultiplier × BaseFare + IncentiveBonus — PlatformCommission — WelfareFee — TDS
```

| Component | Source | Notes |
|---|---|---|
| BaseFare | Per-order fixed rate (configurable by zone) | ₹15-25 per delivery |
| DistanceBonus | ₹5/km beyond 2km | Computed from Logistics ETA distance |
| SurgeMultiplier | Dispatch surge zone × 1.0-2.5x | From Dynamic Pricing |
| IncentiveBonus | Per-shift target bonus | Defined in partner contracts |
| PlatformCommission | 15-25% of delivery fee | Platform revenue share |
| WelfareFee | ₹0.50/delivery (Karnataka Gig Act) | Mandatory deduction |
| TDS | 1% if annual payout > ₹3L | Tax deducted at source |

**Fields added to `rider_earnings`:**
- `base_fare Paisa`
- `distance_bonus Paisa`
- `surge_multiplier float`
- `incentive_bonus Paisa`
- `platform_commission Paisa`
- `welfare_fee Paisa`
- `tds_deduction Paisa`
- `net_amount Paisa` (amount after all deductions = the actual payout amount)

### Partner Payout Calculation

```
PartnerPayout = OrderRevenue — PlatformCommission — MarketingContribution + IncentiveBonus
```

| Component | Source | Notes |
|---|---|---|
| OrderRevenue | Sum of all order totals (minus refunds) | Weekly aggregation |
| PlatformCommission | 15-25% of order value | Per-partner contract rate |
| MarketingContribution | Optional: 5-10% if partner opts into platform promos | Configurable |
| IncentiveBonus | Per-target bonus (e.g., < 2% cancellation rate) | Contract-defined |

**Fields added to `vendor_earnings`:**
- `order_revenue Paisa`
- `platform_commission Paisa`
- `marketing_contribution Paisa?`
- `incentive_bonus Paisa?`
- `net_amount Paisa`

### Platform Revenue Recognition

| Revenue Stream | Recognition | Accounting Entry |
|---|---|---|
| Platform commission (delivery fee) | At DELIVERED | Dr: Platform Receivable, Cr: Commission Revenue |
| Platform commission (order %) | At DELIVERED | Dr: Platform Receivable, Cr: Commission Revenue |
| Welfare fee (rider deduction) | At PAYOUT | Dr: Welfare Fee Payable, Cr: Cash |
| Marketing contribution | At order placement | Dr: Marketing Expense, Cr: Partner Payable |
| Surge revenue share | At DELIVERED | Dr: Platform Receivable, Cr: Surge Revenue |

Revenue is accrued at order delivery and recognized when the settlement batch is confirmed. Deferred revenue (refunded orders) is reversed.

### Notification Service (:3005) — `@faltu/db/notification`

| Entity | Key Fields | Notes | | `Notification` | `id`, `userId`, `channel` (push/sms/whatsapp/email), `templateId`,
`status` | Fire-and-forget via Redpanda. Best-effort delivery. | | `PushProvider` | Interface — `FcmPushProvider`,
`NoopPushProvider` | Abstracted behind interface for testability. |

### Delivery Matching Service (:3017) — `@faltu/db/matching` (Redis + PostgreSQL)

| Entity | Key Fields | Notes | | `RiderScore` | `riderId`, `orderId`, `score`, `etaToStore`, `etaToCustomer`, `surgeMultiplier` | Computed at match time. Stored in Redis with 60s TTL (see ADR-039). Key: `rider:{riderId}:score`. | | `AssignmentRecord` | `id`, `orderId`, `riderId`, `score`, `factors` (JSONB), `batchMode`, `accepted`, `acceptanceMs` | Append-only, PostgreSQL. |

### Location Ingestion Service (:3013) — `@faltu/db/location` (Redis + ScyllaDB)

| Entity | Key Fields | Notes | | `GPSReading` | `riderId`, `timestamp`, `lat`, `lng`, `speed`, `heading`, `h3Index` | Ingest payload from delivery app. `accuracy` and `batteryLevel` are accepted but not persisted. | | `SnappedPosition` | `riderId`, `timestamp`, `lat`, `lng`, `snappedLat`, `snappedLng`, `h3Index`, `speed`, `heading`, `mapMatchProvider` | Output of Valhalla/OSRM map matching. Stored in Redis key `rider:{riderId}:location` (Hash, overwrite). `mapMatchProvider` is `'valhalla'`, `'osrm'`, or `'fallback'`. | | `NearestRiderCache` | `hex:{citySlug}:{h3Index}` | Redis Sorted Set: `ZADD hex:gurgaon:8b62a3b <timestamp> <riderId>`. 30s TTL. Queried via kRing (see ADR-039). |

### Fraud Detection Service (:3023) — `@faltu/db/fraud`

| Entity | Key Fields | Notes | | `FraudScore` | `id`, `entityId`, `scoreType`, `score`, `features` | Real-time: speed
checks (>250 km/h), hex jump limits (5 hex/5s), payment velocity. | | `FraudFlag` | `id`, `entityId`, `reason`,
`severity`, `reviewed` | Flag → manual review queue. |

### State Machine Service (:3024) — `@faltu/db/state-machine`

| Entity            | Key Fields                                                            | Notes                                                         |
| ----------------- | --------------------------------------------------------------------- | ------------------------------------------------------------- |
| `StateTransition` | `id`, `entityType`, `entityId`, `fromState`, `toState`, `validatedAt` | Formal directed graph. Every transition validated and logged. |

---

## Domain: Discovery (PostgreSQL + Specialized Stores)

### Catalog Service (:3001) — `@faltu/db/catalog`

| Entity | Key Fields | Notes | | `Store` | `id`, `ownerId`, `name`, `type`, `location`, `deliveryRadius` | Hyperlocal —
all queries require `storeId`. | | `MasterProduct` | `id`, `name`, `category`, `unit`, `image` | Global metadata source
of truth. | | `Product` | `id`, `masterProductId`, `storeId`, `stockCount`, `price` (paisa) | Local mirror with
per-store price override. |

### Search Service (:3010) — Typesense + OpenSearch + Qwen2

| Index      | Engine         | Contents                                                        | Sync                                   |
| ---------- | -------------- | --------------------------------------------------------------- | -------------------------------------- |
| `products` | Typesense      | Product name, description, category, store, price, geo-location | CDC: PostgreSQL → Redpanda → Typesense |
| `stores`   | Typesense      | Store name, type, rating, location, delivery radius             | CDC: PostgreSQL → Redpanda → Typesense |
| `logs`     | OpenSearch     | Service logs, support tickets                                   | Direct write from services             |
| `semantic` | Qwen2 HNSW ANN | 256-dim embeddings for query/document                           | Biweekly reindex, blue/green columns   |

### User Service (:3014) — `@faltu/db/user`

| Entity | Key Fields | Notes | | `User` | `id`, `firebaseUid`, `role`
(buyer/rider/picker/packer/kitchen/partner/support_agent/manager/admin), `phone` | OAuth 2.0 via Firebase Auth. RBAC
with 9 roles. | | `Address` | `id`, `userId`, `label`, `lat`, `lng`, `fullAddress` | Geo-tagged for hyperlocal
serviceability. | | `Session` | `id`, `userId`, `token`, `expiresAt` | Redis — TTL-based. |

### Cart Service (:3019) — Redis (hot) + PostgreSQL (cold)

| Entity | Key Fields | Notes | | `Cart` | `id`, `userId`, `storeId`, `items`, `total` (paisa) | Redis hot path. TTL: 24h. Survives across devices. On Redis eviction before cold-store write, cart data is silently lost — `lastModified` timestamp triggers a write-back to PostgreSQL every 5 min to bound the window. | | `CartSnapshot` | `id`, `cartId`, `items`, `total`, `archivedAt` | PostgreSQL cold storage. Written on checkout or expiry. |
24h. Survives across devices. | | `CartSnapshot` | `id`, `cartId`, `items`, `total`, `archivedAt` | PostgreSQL cold
storage. Written on checkout or expiry. |

### Dynamic Pricing Service (:3015) — `@faltu/db/pricing` + ML model

| Entity | Key Fields | Notes | | `SurgeMultiplier` | `zoneId`, `multiplier`, `validUntil`, `triggerReason` |
Pre-computed, cached 5 min. Demand > supply × threshold. | | `PriceHistory` | `storeId`, `productId`, `price`,
`timestamp` | Feature store for ML model training. |

### Recommendations Service (:3020) — `@faltu/db/recommendations` + ML model

| Entity | Key Fields | Notes | | `UserRecommendation` | `userId`, `storeIds`, `productIds`, `scores`, `refreshedAt` |
Pre-computed, refreshed every 15 min. Hybrid CF + content-based + popularity. | | `UserEmbedding` | `userId`,
`embedding`, `version` | LLM-generated user preference vector. |

### Ratings Service (:3016) — `@faltu/db/ratings`

| Entity | Key Fields | Notes | | `Review` | `id`, `entityId`, `entityType` (store/rider), `userId`, `rating`, `text`,
`moderated` | Append-only. Auto-moderation for spam/profanity. | | `RatingAggregate` | `entityId`, `entityType`,
`averageRating`, `totalCount`, `decayWeighted` | Decay-weighted (recent = higher weight). |

---

## Domain: Ecosystem (PostgreSQL)

### B2B Supply Chain (:3021) — `@faltu/db/b2b`

| Entity | Key Fields | Notes | | `SupplyOrder` | `id`, `restaurantId`, `sku`, `quantity`, `deliveryDate`, `status` |
Ingredient procurement for partner restaurants. | | `InventoryForecast` | `sku`, `storeId`, `predictedDemand`,
`confidenceInterval` | ML-powered demand forecasting. |

### Quick Commerce (:3022) — `@faltu/db/qcom`

| Entity | Key Fields | Notes | | `QComStore` | `id`, `name`, `location`, `inventoryTier` | Separate dark-store fleet.
Shares rider network. | | `QComOrder` | `id`, `storeId`, `items`, `status`, `pickerId` | 10-min essentials — distinct
from food orders. |

### Content Moderation (:3025) — `@faltu/db/moderation`

| Entity | Key Fields | Notes | | `ModerationQueue` | `id`, `contentType` (review/image/video), `contentId`, `status`,
`autoFlags` | Auto-flag: profanity, spam, violence. Human review for edge cases. | | `ImageHash` | `hash`, `contentId`,
`matchedCount` | Perceptual hashing for duplicate detection. |

---

## Shared Infrastructure

### Idempotency (all services)

| Entity              | Key Fields                                     | Notes                                                   |
| ------------------- | ---------------------------------------------- | ------------------------------------------------------- |
| `IdempotencyRecord` | `key` (deterministic), `response`, `createdAt` | Used across all mutating operations. TTL-based cleanup. |

### Temporal Workflow (Saga Orchestration)

| Entity | Key Fields | Notes | | `WorkflowExecution` | `id`, `workflowType`, `status`, `input`, `result` | Temporal
visibility store (PostgreSQL). | | `ActivityTask` | `id`, `workflowId`, `activityType`, `status`, `retryCount` |
Deterministic replay. Idempotent activities. |

---

## Legacy: Firestore Real-Time Schema (Migrating to WebSocket)

Firestore is used for client-facing real-time sync (being replaced by WebSocket push layer in Stage 2). Services write
to PostgreSQL → publish to Redpanda → consumers sync to Firestore.

| Collection | Use Case | Key Fields | | `riders` | Live location tracking | `location` (Geopoint), `status` (idle/busy)
| | `order_tracking` | Buyer-facing status map | `riderLat`, `riderLng`, `eta` | | `system/demand_map` | Admin heatmaps
| `clusters` (sector intensity) | | `safety_alerts` | Emergency interventions | `level` (CRITICAL/WARN), `type` (SURGE)
|

---

## Entity Relationship Diagram (Core)

```mermaid
erDiagram
    Facility ||--o{ Store : "maps to"
    Store ||--o{ Product : "holds stock"
    MasterProduct ||--o{ Product : "metadata master"
    Store ||--o{ Order : "receives"
    Order ||--o{ OrderItem : "contains"
    Order ||--o{ OrderEvent : "OrderEvent audit trail"
    Order ||--o{ Transaction : "payment"
    Order ||--o{ RiderEarning : "rider payout"
    Order ||--o{ VendorEarning : "store payout"
    Order ||--o{ AppliedPromotion : "applies"
    Promotion ||--o{ AppliedPromotion : "redeemed by"
    StockSlot ||--o{ InventoryLedger : "audited by"
    Product ||--o{ ReplenishmentRequest : "needs"
    Order ||--o{ DispatchBatch : "assigned to"
    Rider ||--o{ DispatchBatch : "delivers"
    Store ||--o{ User : "operated by"
    Order ||--o{ FraudScore : "screened by"
```

---

## Monetary Invariant

> All monetary fields (`price`, `amount`, `total`, `tax`, `discount`, `earning`) MUST be stored as `Int` (Paisa). `CHECK (amount > 0)` enforced at DB level for Transaction.amount and OrderItem.unitPrice.
> Floating-point `Float` or `Decimal` types are strictly forbidden for currency.

## Data Retention

| Tier | Examples | Hot Storage | Cold Storage | Deletion Policy |
|---|---|---|---|---|
| **Transactional** | Orders, Transactions, Payouts | PostgreSQL (indefinite) | S3 Parquet (7yr) | No deletion (financial record) |
| **Operational** | Rider location, picker state | ScyllaDB (30d TTL) | S3 Parquet (90d) | Purge after cold retention |
| **Analytical** | Analytics events | ScyllaDB (30d TTL) | S3 Parquet (7yr) | Purge after cold retention |
| **Debug** | Service logs, error traces | OpenSearch (30d) | S3 (90d) | Purge after cold retention |
| **Transient** | Cart, session, cache | Redis (TTL-based) | None | On TTL expiry |

---

## Database Integrity & Indexing

### Constraint Policy

| Rule | Enforcement | Examples |
|---|---|---|
| **Monetary ranges** | CHECK | `amount > 0` on Transaction, `quantity > 0` on OrderItem, `rating BETWEEN 1 AND 5` on Review |
| **Status fields** | PostgreSQL ENUM | `Transaction.status`, `Order.status`, `DisputeStatus`, `RefundStatus` — prevents invalid values |
| **Natural key uniqueness** | UNIQUE | `StockSlot(store_id, product_id)` for idempotent UPSERT, `AppliedPromotion(order_id, promotion_id)` against double-apply, `RiderEarning(order_id)` / `VendorEarning(order_id)` for payout idempotency, `ProcessedWebhook(provider_id, provider_event_id)` for webhook dedup |
| **Foreign key referential action** | ON DELETE | RESTRICT for Product→OrderItem (prevent orphaned line items), CASCADE for Order→OrderEvent (events deleted with order), SET NULL for optional FKs |
| **Wallet integrity** | CHECK + trigger | `CHECK (balance >= 0)` on Wallet, `CHECK (amount != 0)` on WalletTransaction |
| **Slot reservation safety net** | Exclusion constraint | `EXCLUDE USING gist (store_zone_id WITH =, tsrange(valid_from, valid_to) WITH &&)` — prevents overlapping reservations per zone if Redis lock fails |
| **FSSAI compliance** | CHECK | `expiryDate > mfgDate` and `expiryDate IS NOT NULL` for food-product InventoryBatch rows |

### Index Policy

| Index Type | Where | Rationale |
|---|---|---|
| **FK index** | Every foreign key column (Order.storeId, OrderItem.orderId, Transaction.orderId, Picklist.orderId, etc.) | Prevents sequential scans on JOINs. Created as `INDEX CONCURRENTLY` in migrations. |
| **Composite** | `Order(buyer_id, created_at DESC)` — buyer order history; `Order(store_id, status, created_at DESC)` — store order queue | Multi-column WHERE + ORDER BY without separate sort |
| **Partial** | `Order(store_id, created_at)` WHERE status NOT IN ('DELIVERED','CANCELLED','REFUNDED') — active orders per store; `ReplenishmentRequest(store_id)` WHERE status = 'PENDING' — pending replenishment | Filters out 80%+ of rows for status-filtered queries |
| **Covering** | `Order(buyer_id, created_at) INCLUDE (status, total_amount)` — index-only scans for order list queries | Avoids heap lookups for frequently accessed columns |
| **BRIN** | `order_events` on `created_at` — append-only, time-ordered, monthly partitions | 100-1000x smaller than B-tree, faster range scans on time-series audit trail |
| **GIN** | `Promotion.conditions` (JSONB) — queries filtering on condition keys | Enables `@>`, `?`, `?|` JSONB operators without sequential scan |
| **Deadline index** | `SLATimer(deadline)` — cron sweep for expired timers | Without this, every SLA check is a full table scan |

### Index Maintenance

- **Bloat monitoring:** Weekly `pgstattuple` scan on top-10 largest tables. Run `pg_repack` when bloat exceeds 20%.
- **Unused index detection:** Query `pg_stat_user_indexes` — any index with `idx_scan = 0` over 7 days is flagged for review.
- **Index-only scan coverage:** Target > 90% of read queries covered by an index that includes all fetched columns.

### Materialized Views

| View | Refresh | Purpose |
|---|---|---|
| `store_hourly_metrics` | Every 5 min (CONCURRENTLY) | Preps: avg prep time, rider acceptance rate, stockout rate by hour — avoids repeated sequential scans of OrderEvent + StockSlot |
| `rider_performance_weekly` | Every hour | Decay-weighted average rating, acceptance rate, on-time delivery % — feeds Partner payout incentive calculation |
