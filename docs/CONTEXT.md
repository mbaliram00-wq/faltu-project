# Context — Ubiquitous Language

**Last Updated:** 2026-11-21
**Status: Implemented** (glossary) — terms apply project-wide; not every term has a live subsystem yet

 > Canonical glossary for Faltu's grocery / quick-commerce and restaurant-delivery product. This file standardizes domain language; code, API contracts and `IMPLEMENTATION_STATUS.md` remain authoritative for live behavior. Alternative names
> found in docs or code are listed as _Deprecated aliases_ — do not use them in new work.

---

## 1. Core Order Fulfilment

### Order

The central entity representing a buyer's purchase. Every order flows through a formal state machine (see states below).

_Deprecated aliases:_ none

### OrderItem / LineItem

A single product (SKU) within an Order, with quantity, price at time of add, and any substitutions applied.

_Deprecated aliases:_ `LineItem` (acceptable but less preferred)

### OrderEvent

Append-only audit trail of every state transition on an Order. Stored in `order_events` table. Immutable.

_Deprecated aliases:_ `event log`, `audit trail`

### Order Status States

All canonical values are `SCREAMING_SNAKE`. The three-dialect rule (state machine / Prisma / types) is defined in
ADR-010.

| State                | Definition                                            | Terminal | Notes                                               |
| -------------------- | ----------------------------------------------------- | -------- | --------------------------------------------------- |
| `CREATED`            | Order record created, payment not yet initiated       | No       | Entry state                                         |
| `PENDING_PAYMENT`    | Payment session opened, awaiting completion           | No       | New — SLA timer does NOT start here                 |
| `PAYMENT_CONFIRMED`  | Payment verified and captured                         | No       | SLA timer starts. Renamed from `CONFIRMED`          |
| `STORE_ACCEPTED`     | Store/partner has accepted the order                  | No       |                                                     |
| `PICKING`            | Picker is assembling items                            | No       | On a cuisine store (Mode F) this is kitchen prep    |
| `PACKING`           | Picker packing items into bags                       | No       |                                                     |
| `PACKED`             | All items packed, order on handoff shelf              | No       | On a cuisine store (Mode F) this is ready for rider  |
| `ASSIGNED`           | Rider assigned to the order                           | No       | Not `DRIVER_ASSIGNED`                               |
| `PICKED_UP`          | Rider scanned and collected the order                 | No       |                                                     |
| `IN_TRANSIT`         | Rider en route to customer                            | No       | Not `OUT_FOR_DELIVERY`                              |
| `DELIVERED`          | Order delivered to customer                           | No       | Fulfilment endpoint; `RETURN_REQUESTED` reopen path |
| `RETURN_REQUESTED`   | Buyer requested a post-delivery quality return        | No       | Within `RETURN_WINDOW_MS` of DELIVERED              |
| `REJECTED`           | Return refused by ops; terminal                       | No       | Order stays delivered; no refund                    |
| `FAILED_DELIVERY`    | Rider could not complete delivery                     | No       | Triggers RE_ATTEMPT or RETURNED                     |
| `RE_ATTEMPT`         | Second delivery attempt                               | No       | Max 2 retries → RETURNED on 3rd failure. Enforced in `PATCH /orders/:id/status`: `reattemptBlocked(countFailedDeliveries(orderId))` blocks `RE_ATTEMPT` at 3 `FAILED_DELIVERY` events with `409 MAX_REATTEMPTS`. `RETURNED` remains open. |
| `RETURNED`           | Order returned to store/warehouse                     | No       |                                                     |
| `CANCELLED`          | Order cancelled before rider departure                | No       | Allowed from CREATED through PACKED; → REFUNDED     |
| `REFUNDED`           | Money returned to buyer                               | No       | Follows CANCELLED when payment occurred             |
| `SETTLEMENT_PENDING` | Payout Settlement calculation in progress             | No       |                                                     |
| `SETTLED`            | Payout to rider/vendor completed                      | Yes      |                                                     |

### Allowed Transitions (canonical)

Adjacency list — mirrors `packages/modules/order/src/state-machine.ts` 1:1:

```
CREATED            → PENDING_PAYMENT | CANCELLED
PENDING_PAYMENT    → PAYMENT_CONFIRMED | CANCELLED
PAYMENT_CONFIRMED  → STORE_ACCEPTED | CANCELLED
STORE_ACCEPTED     → PICKING | CANCELLED
PICKING            → PACKING | PACKED | CANCELLED
PACKING            → PACKED | CANCELLED
PACKED             → ASSIGNED | CANCELLED
ASSIGNED           → PICKED_UP
PICKED_UP          → IN_TRANSIT
IN_TRANSIT         → DELIVERED | FAILED_DELIVERY
FAILED_DELIVERY    → RE_ATTEMPT | RETURNED
RE_ATTEMPT         → IN_TRANSIT | RETURNED
DELIVERED          → RETURN_REQUESTED
RETURN_REQUESTED   → RETURNED | REJECTED | DELIVERED
RETURNED           → SETTLEMENT_PENDING
REJECTED           → (terminal)
CANCELLED          → REFUNDED
REFUNDED           → SETTLEMENT_PENDING
SETTLEMENT_PENDING → SETTLED
SETTLED            → (terminal)
```

Note: `REFUNDED → SETTLEMENT_PENDING` is the implemented direction (refund of a paid cancel
still leaves rider/vendor payout to settle). `RETURNED` reaches settlement directly; the refund
for a post-delivery return fires on the `RETURN_REQUESTED → RETURNED` transition.

Mode F (restaurant) partner verbs reuse `CANCELLED` — they add no status:

| Term | Meaning | Owner |
| --- | --- | --- |
| **Merchant reject** | Kitchen refuses a live order (`PAYMENT_CONFIRMED` / `STORE_ACCEPTED`) with a reason code (`IOOS`, `KITCHEN_CLOSED`, `TOO_BUSY`, `OTHER`). `IOOS` also sets `Product.listed = false` so the item stops appearing in catalog lists/search. Only on a menu store — a dark store out-of-stock is picker substitution. | `merchantRejectOrder` |
| **Merchant-agreed cancellation (MAC)** | On a menu store, a *buyer* cancel from `STORE_ACCEPTED` through `PACKED` parks instead of cancelling. The park is Redis `faltu:order:mac:{orderId}`, **never** an order status; the order shape carries `mac: "PENDING" \| null`. The kitchen answers `confirm` (real cancel, refund included) or `deny` (order untouched). Buyer cancel from `CREATED`/`PENDING_PAYMENT`/`PAYMENT_CONFIRMED` still cancels immediately. Support/manager/admin cancels never park. | `requestMerchantCancel` / `decideMerchantCancel` |
| **Kitchen prep minutes** | Optional `Order.prepMinutes` the partner commits to when accepting (`STORE_ACCEPTED`), 1–180. Display only — never enforced — and never overwritten once set. Prefer this over a target-ready SLA until the backend owns one. | `transitionOrder` |
| **Acceptance SLA sweep** | Background sweep that cancels **menu-store** orders still at `PAYMENT_CONFIRMED` after `ACCEPT_TIMEOUT_MS` (90 s), via the ordinary `CANCELLED` transition. Dark stores are skipped — they auto-accept, so nothing is ever unaccepted. | `expireUnacceptedOrders` |
| **Auto-accept (Mode Q)** | A dark store (`Store.cuisine` null) has no human accept step. `advanceToPaymentConfirmed` moves a paid dark-store order straight to `STORE_ACCEPTED` (actor `system:auto-accept`), which also writes the picklist. A menu store still stops at `PAYMENT_CONFIRMED` for the kitchen. | `advanceToPaymentConfirmed` |

`Product.listed` (default `true`) is a catalog-visibility flag, not a stock counter —
stock lives in `StockSlot` for Mode Q; a menu store has no stock rows at all. Buyer lists on a dark store are shelf-backed — `available === 0` is omitted by default. A menu store is `listed`, not a count.

### Picklist

A zone-sorted list of items for a Picker to collect. Optimised by store layout to minimise walk distance.

_Deprecated aliases:_ `pick path`

### OrderBatch

A group of orders assigned together to a single picker (for batch picking) or rider (for bundle delivery) for
operational efficiency.

_Deprecated aliases:_ `batch` (ambiguous), `order batch`, `dispatch batch`

### Multi-Vendor Order

A single Order containing items from multiple stores/partners. Handled via SAGA orchestration (Temporal) with
compensating transactions per sub-order.

_Deprecated aliases:_ `split order`

---

## 2. Users & Roles

### Buyer

The end consumer who places orders. The highest-traffic actor in the system.

_Deprecated aliases:_ `customer`, `consumer`

### Rider

The delivery person who transports orders from store to customer.

_Deprecated aliases:_ `delivery partner`, `driver`

### Picker

The store worker who walks aisles and collects items for an order. Distinct from Packer.

_Deprecated aliases:_ `store picker`

### Packer

The store worker who receives picked items, verifies weight, packs bags, and places the order on the handoff shelf.
Distinct from Picker.

_Deprecated aliases:_ none

### Partner

A business operator who owns/operates one or more facilities. The canonical role — `type` discriminator determines the
facility kind:

| Type              | Facility                      | App Surface            |
| ----------------- | ----------------------------- | ---------------------- |
| `restaurant`      | Restaurant Kitchen            | Faltu Dark Store |
| `dark_store`      | Standard / Gourmet Dark Store | Faltu Dark Store |
| `qcom_dark_store` | QCom Dark Store               | Faltu Dark Store |
| `kirana`          | Kirana Node                   | Faltu Dark Store |

_Deprecated aliases:_ `vendor`, `merchant`, `store partner`, `restaurant partner`

### Chef / Kitchen Staff

Food preparation worker in a Restaurant Kitchen, Cloud Kitchen, or Micro-Kitchen.

_Deprecated aliases:_ `cook`, `kitchen staff`

### Manager

Supervisor of a single facility (dark store or kitchen). Responsible for local inventory, picker schedules, and
operational metrics.

_Deprecated aliases:_ `store manager`, `operations manager`

### Support Agent

Customer support operator handling tickets, refunds, and escalation.

_Deprecated aliases:_ `customer support agent`

### Admin

System-wide operator with access to all facilities, fraud monitoring, configuration, and incident response.

_Deprecated aliases:_ `ops admin`, `system admin`

### Supplier

External entity supplying inventory to the platform. Used primarily in the B2B Supply Chain domain.

_Deprecated aliases:_ `farm partner`, `wholesaler`, `distributor`

---

## 3. Facilities

### Facility

Abstract parent concept for any physical location in the platform. Never instantiated directly — use a sub-type.

### Dark Store

Warehouse-style facility where inventory is picked by Pickers. No dine-in or customer walk-in. Sub-types:

| Type       | Description                                                  |
| ---------- | ------------------------------------------------------------ |
| `standard` | Groceries + essentials, full range                           |
| `qcom`     | Smaller footprint, higher-velocity SKUs, quick-commerce-only |
| `gourmet`  | Premium/long-tail products, temperature-controlled zones     |

_Deprecated aliases:_ `MFC` (micro-fulfillment center)

### Restaurant Kitchen

A food-preparation facility operating under a single brand. Faltu models the restaurant's delivery-ordering and fulfilment surface only. Dine-in and table-service workflows are outside product scope.

### Cloud Kitchen

A multi-brand food-preparation facility used to prepare Faltu delivery orders. Multiple brands may share kitchen infrastructure; the platform models ordering and delivery fulfilment, not dine-in.

_Deprecated aliases:_ `dark kitchen`

### Micro-Kitchen

A small food-preparation area inside a Dark Store — no customer-facing service. Pattern: Blinkit Bistro, Zepto Cafe.

### Kirana Node

A third-party operated neighbourhood store acting as a micro-warehouse. Functions as both a B2B supply drop point and a
QC last-mile dispatch node. The Kirana Partner operates the facility; inventory flowing through it is owned by the
platform.

_Deprecated aliases:_ `kirana store`

### Handoff Shelf

Physical shelf where Packed orders wait for Rider pickup. Capacity-limited per store. Rider scans QR code (on shelf or
bag tag) to unlock and confirm `PICKED_UP`.

_Deprecated aliases:_ `handoff rack`, `packing shelf`

---

## 4. Inventory & Stock

### StockSlot

An atomic unit of stock — one physical instance of one SKU at one facility at one point in time.
Implemented lifecycle (`packages/db/prisma/schema.prisma`; aggregate quantities per status):

| Status      | Meaning                                                      |
| ----------- | ------------------------------------------------------------ |
| `AVAILABLE` | Sellable stock at the facility                               |
| `SOFT`      | Held by a cart add, TTL-bound (`reservedUntil`, 60 s)        |
| `HARD`      | Reserved at checkout initiation (promoted from SOFT)         |
| `CONSUMED`  | Order delivered, stock permanently deducted                  |

All transitions use conditional `updateMany` (race-safe):
`AVAILABLE → SOFT` on cart add (`soft_stock_hold` flag); `SOFT → HARD` on order
create (promote; falls back to a fresh `AVAILABLE` reserve for never-held lines);
`SOFT → AVAILABLE` on cart remove/abandon (best-effort — the TTL sweep catches leaks);
`HARD → AVAILABLE` on cancel/failed-delivery. The unit-model `EXPIRED`/`RELEASED`
statuses are **not stored** — expiry and abandonment return quantity to `AVAILABLE`
directly (no ghost rows). Do not use them in new work.

_Deprecated aliases:_ `stock unit`, `inventory slot`

### SoftReservation

A temporary, TTL-bound hold on a StockSlot created when a Buyer adds an item to cart —
implemented as the `SOFT` status with `reservedUntil` (60 s), swept lazily. Promoted to
HARD at checkout. Gated by the `soft_stock_hold` feature flag.

### FEFO

First Expired, First Out — the picking algorithm that prioritizes InventoryBatches with the earliest `expiryDate`.
Ensures fresher stock is delivered to buyers and reduces waste. Applies at picker pack station, not at consumer PDP.

### InventoryBatch

A tracked group of StockSlots sharing the same `batchNumber`, `mfgDate`, `expiryDate`, and `fssaiCompliant` flag. Used
for expiry tracking, FEFO picking, and recall workflows. Contrast with OrderBatch (operational grouping of orders).

_Deprecated aliases:_ `batch` (ambiguous — use InventoryBatch or OrderBatch to disambiguate)

| Attribute        | Type    | Purpose                               |
| ---------------- | ------- | ------------------------------------- |
| `batchNumber`    | string  | Picker scan at pack, regulatory audit |
| `mfgDate`        | date    | Consumer PDP display                  |
| `expiryDate`     | date    | Consumer PDP display + FEFO sort      |
| `fssaiCompliant` | boolean | Regulatory                            |
| `status`         | enum    | `ACTIVE` / `RECALLED` / `EXPIRED`     |

### ReplenishmentRequest

A request to restock inventory at a facility. Triggered by: ML forecast (sets reorder point) → auto-fire when stock
drops below threshold → manual override by Manager (exceptional).

_Deprecated aliases:_ `reorder`, `restock request`

### DemandForecast

A shared ML prediction of future demand, scoped per facility. Consumed by Inventory Service, B2B Supply Chain, and QCom
— forecasting engine is shared, feature selection differs per domain.

_Deprecated aliases:_ `demand prediction`, `sales forecast`

---

## 5. Payment & Financial

### Paisa

The canonical integer currency unit. ₹1 = 100 paisa. All monetary values stored and transmitted as integers. Display
conversion happens at the UI layer only.

_Deprecated aliases:_ `cents` (incorrect for INR — do not use), `SmallestCurrencyUnit` (acceptable internationalisation
alias)

### PaymentProvider

A PSP (Payment Service Provider) integrated into the platform. One PSP may serve multiple roles via separate records:

| `type`       | Responsibility                         |
| ------------ | -------------------------------------- |
| `checkout`   | Hosts checkout UI, captures payment    |
| `settlement` | Handles payouts to riders/partners     |
| `wallet`     | Manages in-app wallet/top-ups (future) |

Each record has independent circuit breaker, retry, and failover configuration.

_Deprecated aliases:_ `payment gateway`

### Transaction

A single payment event record. Immutable after creation. Links to Order via `orderId`.

_Deprecated aliases:_ `payment transaction`, `financial transaction`

### Payout Settlement

The calculation and aggregation phase of what is owed to a Rider or Partner. Runs as a weekly batch process. Produces a
settlement report that feeds into Payout. A calculated amount must come from an approved, effective-dated policy; the
batch must fail closed rather than invent a compensation rate.

- **Rider:** weekly rider settlements are disabled until Finance/Operations approve a versioned rate card with effective dates
  and immutable historical calculation inputs. If the selected week contains delivered rider assignments, the batch returns
  `409 RIDER_RATE_CARD_NOT_CONFIGURED` before writing rider or partner settlements.
- **Partner** (menu stores only): 15% of `totalPaisa - deliveryFeePaisa`. Dark stores get no partner line.

_Deprecated aliases:_ `Settlement` (ambiguous — use Payout Settlement or Financial Settlement)

### Financial Settlement

Reconciliation of transactions with Payment Service Providers (PSPs). Separate from Payout Settlement — this is about
making sure PSP-reported amounts match internal ledgers.

### Payout

The actual money transfer to a Rider's or Partner's registered account. Follows Settlement. Irreversible after
execution.

**Exception — Payout Reversal:** If fraud is detected AFTER payout execution (e.g., fake deliveries, collusion), the platform can initiate a clawback:
1. Deduct amount from NEXT payout to the same recipient
2. If no future payout is expected (recipient offboarded), send a demand notice via registered post
3. Legal escalation for amounts > ₹10,000
4. Clawbacks are tracked separately in `payout_clawbacks` table and do NOT modify the original payout record (audit trail integrity)

_Deprecated aliases:_ `earnings transfer`

### Earnings

The real-time, read-only display of accrued amounts visible to Riders and Partners. Always-available, does not represent
actual money movement until Settlement + Payout complete.

### Refund

Money returned to a Buyer's original payment source. Always follows a `CANCELLED` or `RETURNED` order where payment had
been `PAYMENT_CONFIRMED`. Handled via SAGA orchestration.

### IdempotencyKey

API-level idempotency mechanism. Key is caller-supplied **per logical mutation** (UUID), stored with a payload hash.
Reusing the same key with a different body is `IDEMPOTENCY_MISMATCH`. Do **not** derive the key from
`userId + vendorId + totalAmount` — identical legitimate checkouts collide. Order-creation keys: Redis-backed, 24 h
TTL. Payment-checkout keys: stored on the `Payment` row (non-expiring) — never recycle a key across payment lifecycles.

### ProcessedWebhook

Payment-level dedup mechanism. Keyed by `gatewayTxId`. Protects against PSP webhook replay.

---

## 6. Dispatch & Delivery

### Delivery Matching

The service responsible for multi-factor rider scoring and assignment. Owns the `Assignment Delay` variable in the
Delivery Time Equation. Decisions: distance, ETA, rating, surge multiplier, rider availability.

### Dispatch

The service responsible for fleet telemetry, Eagle Eye monitoring, demand clustering, and surge zone detection.
Post-assignment — does NOT perform rider matching.

_Deprecated aliases:_ none (previously conflated with Delivery Matching)

### Dispatch vs Delivery Matching (boundary)

| Dimension   | Dispatch                                                | Delivery Matching                             |
| ----------- | ------------------------------------------------------- | --------------------------------------------- |
| **Role**    | Fleet management, telemetry, surge detection            | Rider scoring, assignment decision            |
| **When**    | Post-assignment (rider is already on route)             | Pre-assignment (rider not yet chosen)         |
| **Owns**    | Eagle Eye, demand clustering, surge zone identification | RiderScore, Assignment Delay, offer lifecycle |
| **Outputs** | SurgeEvent (zone + intensity), fleet telemetry          | DispatchOffer (which rider, which order)      |

### DispatchOffer

An offer of a delivery assignment sent to a specific Rider. Implemented lifecycle
(offers are born `OFFERED` — there is no separate `CREATED` state):

```
OFFERED → ACCEPTED
        → DECLINED   (rider actively rejects — own offer closes, rivals stay open)
        → EXPIRED    (rider did not respond in time)
        → WITHDRAWN  (system retracted due to better match)
```

A decline leaves the order PACKED; ops re-offer via `POST /dispatch/offers`
(withdraws survivors, re-ranks pool). Decline does not feed the RiderScore
surge-acceptance factor yet.

_Deprecated aliases:_ `offer`

### RiderScore

A composite score computed by Delivery Matching for each candidate rider. Factors: proximity, ETA reliability, rating,
current load, surge acceptance history.

_Deprecated aliases:_ `assignment score`

### Assignment (disambiguation)

The word "assignment" is used for two different resource allocations in the system:

| Qualified term        | Meaning                               | Owner                     |
| --------------------- | ------------------------------------- | ------------------------- |
| **Rider Assignment**  | Assigning a Rider to a delivery order. Starts when the order is `PACKED` (bag or food ready), not when paid — the composition root fires `createOffers` on the `PACKED` transition; rider accepts → `ASSIGNED`. | Delivery Matching Service |
| **Picker Assignment** | Assigning a Picker to a picking batch | Picker Service            |

Always qualify with the role prefix. Unqualified "assignment" is ambiguous.

### Delivery Time Equation

The single governing formula for all delivery architecture:

```
Delivery Time = Max(Assignment Delay + First Mile, Prep Time) + Last Mile
```

| Variable         | Owner             | Target (p99) |
| ---------------- | ----------------- | ------------ |
| Assignment Delay | Delivery Matching | < 60s        |
| First Mile       | Logistics Service | < 3 min      |
| Prep Time        | Picker Service    | < 3 min      |
| Last Mile        | Logistics Service | < 5 min      |

### ETACache / ETA Engine

The component that computes and caches ETA estimates. Uses WeightedEnsemble: historical data + live traffic + ML model.
Owned by Logistics Service. Fallback: static lookup table (store type × time of day → p75 historical).

_Deprecated aliases:_ `ETA`

### SurgeEvent

A signal emitted when a geographic zone has supply/demand imbalance (too few riders or too many orders). Detected by
**Dispatch** (identifies zone + intensity). Consumed by **Dynamic Pricing** (sets multiplier). The detection and pricing
are separate concerns. Live surface: `GET /dispatch/surge/zones` — H3 res-7 demand (active-fulfilment orders per store
coords) × idle-supply cells, rule-based per-zone multiplier; offer-path `getZoneSurgeMultiplier` seam consumes the
store's zone value. 5-min precompute cache is live (`precomputeZoneSurgeCache` — startup + interval writer, cache-first seam read).

_Deprecated aliases:_ `surge`

---

## 7. Discovery & Catalog

### Product

An individual sellable SKU. Always scoped to a specific Store — no global product without store association.

_Deprecated aliases:_ `SKU`, `item`

### MasterProduct

The global metadata record for a product, independent of any store. Contains name, description, brand, category, images.
Stores reference a MasterProduct and override store-specific fields (price, availability).

_Deprecated aliases:_ `master SKU`, `global metadata`

### Catalog

The collection of Products available at a Store. Managed by the Partner. Read-heavy, write-light.

_Deprecated aliases:_ `menu`, `product listing`

### Category

A hierarchical grouping of Products (e.g. Dairy → Milk → Full Cream).

_Deprecated aliases:_ `cuisine` (food-specific — avoid)

### Store

A discovery entity representing a buyer-facing commercial outlet. Maps 1:1 to a Facility in the operations model, but
the Store concept is about _what the buyer sees_ (name, rating, delivery time) while Facility is about _operations_
(inventory, pickers, layout).

_Deprecated aliases:_ none

### Serviceability

The ability for a given location to receive delivery from a given Store. Live surface
(`packages/modules/config`): haversine distance to the seeded city anchor vs `radiusKm`,
plus city hours (`openLocal`/`closeLocal` in `timezone`). Enforced at checkout
(`serviceability_enforcement` flag); the store-selection check and the GeoHash O(1)
index are target design (see [SERVICEABILITY.md](SERVICEABILITY.md)).

_Deprecated aliases:_ `coverage check`, `eligible store`

### Geospatial Index (H3 + GeoHash)

The platform uses two complementary geospatial indexing systems. **Do not conflate them:**

| System | Used For | Resolution | Owner | Status |
|---|---|---|---|---|
| **H3** (Uber hexagonal grid) | Rider location storage, nearest-rider kRing queries | 9 (~170m) live | Dispatch module (`h3-index.ts`, `GET /dispatch/nearest`) | Implemented |
| **GeoHash** | Store serviceability coverage index | 7 (~0.3km) | Serviceability | Implemented — Redis `faltu:geo:store:{cell}` + `POST /config/serviceability/reload` (city-anchor coverage, per-store coords/radius live via `PATCH /config/stores/:storeId/geo`) |

H3's hexagon shape means all neighbors are equidistant — critical for nearest-rider queries. The res-12 (~9m)
position index and per-store coverage (CDC → Redis O(1) store-serviceability lookup, ADR-039) are target design;
do not treat them as live.

_Deprecated aliases:_ `geospatial index`

---

## 8. Cross-Cutting

### SLA (Service Level Agreement)

A tiered concept:

| Tier                | Name                       | Audience                | Measure                               |
| ------------------- | -------------------------- | ----------------------- | ------------------------------------- |
| **Order SLA**       | Delivery promise to buyer  | Buyer, support, product | < 10 min p95                          |
| **Service SLA**     | Per-service latency budget | Engineering, on-call    | Per-service p99 (e.g. search < 200ms) |
| **Operational SLA** | Functional-unit target     | Ops, store managers     | Per-step p99 (e.g. assignment < 60s)  |

_Usage rule:_ Always qualify the tier — "Order SLA", "Service SLA", or "Operational SLA". Unqualified "SLA" is
ambiguous.

### Percentiles (p50 / p95 / p99)

Latency and performance measurements expressed as distribution percentiles. p99 = 99th percentile = only 1 in 100
requests exceeds this value. All SLA targets use p95 (buyer-facing) or p99 (internal budgets) unless explicitly marked
as median (p50).

### Event (disambiguation)

The word "event" is used for three distinct concepts:

| Qualified name      | Purpose                                | Schema                                                          | Storage                   |
| ------------------- | -------------------------------------- | --------------------------------------------------------------- | ------------------------- |
| **OrderEvent**      | Audit trail of order state transitions | `{orderId, fromStatus, toStatus, timestamp}`                    | PostgreSQL `order_events` |
| **Analytics Event** | Product/UX telemetry                   | `domain:action` with properties (e.g. `catalog:product_viewed`) | ScyllaDB / Segment        |
| **System Event**    | Service-to-service async messages      | Redpanda message with key + value                               | Redpanda (Kafka API)      |

Always qualify with the prefix. Unqualified "event" is ambiguous.

### CDC

Change Data Capture — streaming database changes via Debezium → Redpanda for asynchronous index sync (Typesense,
OpenSearch) and cache invalidation. Applied to PostgreSQL tables only.

### TTL

Time to Live — duration after which a record or cache entry auto-expires. Examples: SoftReservation (60 s), Cart (24
h), IdempotencyKey (24 h), Redis cache entries (configurable per service).

### PDP

Product Detail Page — the buyer-facing screen showing product photos, description, price, MFG/expiry date, and
add-to-cart button.

### BFF

Backend for Frontend — an intermediate API layer between the client app and backend services. Handles token management,
session refresh, and payload shaping specific to each app surface. See ADR-024.

### DPoP

Demonstrating Proof of Possession — sender-constrained token binding mechanism. Binds access tokens to a specific client
key pair to prevent token replay if the token is leaked. See ADR-025.

### ReBAC

Relationship-Based Access Control — authorization model where access decisions are based on relationships between
entities (e.g. "Manager can view Picker schedules because Manager supervises the Facility where the Picker works"). See
ADR-026.

### SCIM

System for Cross-domain Identity Management — REST API standard (RFC 7643/7644) for automating user provisioning and
de-provisioning between identity domains. Used for enterprise partner integration. See ADR-028.

### WISMO

Where Is My Order — a customer inquiry type. Tracked as a distinct analytics event to measure delivery experience
quality.

### LEE States

The three fundamental UI states for every screen: **Loading**, **Error**, **Empty**. Implemented as `WSkeleton`,
`WErrorState`, `WEmptyState`. `WOfflineBanner` is a transient overlay, not a fourth state.

### Experiment

A controlled test measuring the causal impact of a change. Has ≥ 2 variants, random assignment, a primary metric, and
statistical significance threshold. Temporary — ends when conclusive.

_Deprecated aliases:_ `A/B test`, `split test`

### Feature Flag

A toggle controlling visibility of a feature. On/off or targeted (user cohort, percentage). No primary metric
requirement. Permanent until the feature is fully shipped or removed.

_Deprecated aliases:_ `feature toggle`

### Analytics Event

A structured telemetry emission from an app or service. Taxonomy: `domain:action` (e.g. `catalog:product_viewed`,
`order:placed`). Defined centrally in ANALYTICS_INSTRUMENTATION.md.

### Saga

A long-running, multi-step transaction spanning multiple services. Implemented via Temporal for orchestration (refund,
delivery failure, multi-vendor orders) or event-driven choreography for simpler flows. Saga workflow definitions are
embedded in the owning service — not in a dedicated orchestration service. Shared patterns (compensation, retry,
idempotency) live in `@faltu/saga-patterns`.

---

## 9. AI & Intelligence

### AI Shopping Assistant

A buyer-facing conversational interface for natural-language ordering, product discovery, cart assistance, and order
tracking. Uses the shared LLM state graph (ADR-021). In-app only.

### MCP Consumer Gateway

An external-facing, programmatic API enabling third-party AI agents to discover products, add to cart, and place orders
via the MCP protocol. Shares the same LLM orchestration logic as the AI Shopping Assistant but runs on an isolated model
instance — a separate Qwen2-7B container with its own context window. Has a different surface, auth model, and rate
limits.

### Shared LLM State Graph

The underlying intent-classification, product-resolution, and cart-operation engine used by both the AI Shopping
Assistant and the MCP Consumer Gateway. Defined in ADR-021.

### Agentic Experimentation Pipeline

A 7-agent LLM pipeline (Signal → Content) that generates A/B experiment variants — copy, layout, pricing treatments. It
is a _creative generator_ only. Measurement and statistical analysis use the existing AB_TESTING.md framework. It does
not replace the experimentation platform.

### Recommendation

The algorithmic selection of _what products to show_ a buyer. Models: Dual-Sequence ReRanker, Cart Contextual Model.
Served by Recommendations Service (`:3020`). Scope: search results, home screen, "you may also like".

### Personalisation

The tuning of _how the experience is presented_ to a buyer. Scope: dynamic pricing, content ordering, push timing,
layout variants. Served by Dynamic Pricing (`:3015`) and AB_TESTING.md framework. Distinct from Recommendation.

### MoE

Mixture of Experts — ML architecture with learned gating between specialized sub-models. Used in the real-time
re-ranking layer (Zepto MoE pattern).

### SHAP

SHapley Additive exPlanations — game-theoretic values that explain individual ML model predictions by attributing impact
to each input feature.

### MILP

Mixed Integer Linear Programming — optimization technique used in route planning, picklist optimization, and delivery
matching scoring.

### Session Context

The Shared LLM State Graph maintains three tiers of context:

| Tier | Scope | Duration | Storage | Contents |
|------|-------|----------|---------|----------|
| **Intra-request** | Single pipeline invocation | 5s (pipeline budget) | In-memory (stages share a context object) | Plan hash, candidate IDs, intermediate scores |
| **Conversation** | Multi-turn assistant session | 30 min inactivity TTL | Redis `session:{userId}:assistant` | Last 5 turns (user + assistant), current cart state, unresolved intents |
| **User preference** | Cross-session memory | 90 days since last activity, then anonymized | PostgreSQL `user_embedding` table with `created_at` + `last_activity_at` | Dietary restrictions, preferred brands, past substitution accept/reject patterns |

Users can view and delete their preference profile via Settings → Privacy → AI Preferences. Deletion is GDPR/DPDP Act
2023 compliant — removes all embedding rows for the user within 24h. Users can also opt out of preference collection
entirely (degrades to session-only context).

The conversation window retains the last 5 turns. When the window is exceeded, older turns are summarized by an LLM
call into a single compressed context token. Voice and text sessions share the same Redis key — they are the same
session, just different input modalities.

_Deprecated aliases:_ none

---

## 10. Timeline References

### Stage vs Round

The project uses two parallel timeline terminologies that map as follows:

| Architecture Stage | CHANGELOG Round | Focus                                             |
| ------------------ | --------------- | ------------------------------------------------- |
| Stage 1 — MVP      | Round 2         | Single-city hyperlocal delivery, 12 core services |
| Stage 2 — Growth   | Round 4         | Multi-city, discovery services, ML surge pricing  |
| Stage 3 — Scale    | Round 5         | Full event-sourcing, multi-region, CQRS           |
| Stage 4 — Next Gen | Round 7         | AI-native commerce, MCP gateway, robotics         |

_Usage rule:_ Use "Stage N" for architecture planning and "Round N" when referencing CHANGELOG history.

## 11. Apps (Canonical Names)

All canonical app names use `kebab-case` matching the Expo app directory. No abbreviations.

| Canonical Name             | Primary Actor        | Deprecated Aliases                           |
| -------------------------- | -------------------- | -------------------------------------------- |
| `buyer-app`                | Buyer                | `consumer app`, `customer app`               |
| `delivery-app`             | Rider                | `rider-app`, `rider application`             |
| `rider-onboarding-app`     | Prospective Rider    | —                                            |
| `picker-packer-app`        | Picker, Packer       | `dark-store-app` (former bundle — now split) |
| `kitchen-app`              | Chef / Kitchen Staff | `KDS app`, `Kitchen Display System`          |
| `dark-store-mobile`           | Partner              | Product name **Faltu Dark Store**. Code: `apps/dark-store-mobile`, web twin `apps/dark-store-web`. Spec: `docs/dark-store/SPEC.md`. Deprecated: `partner-app`, `store partner-app`, `Faltu Partner` |
| `restaurant-mobile`        | Restaurant Partner / Manager | Product name **Faltu Partner**. Code: `apps/restaurant-mobile` (Expo; no web twin yet). Partner role on a cuisine store. Separate from kitchen staff (`kitchen-app`) and grocery partner (`dark-store-mobile`). Formerly deprecated alias `restaurant-partner-app` — un-deprecated 2026-10 |
| `manager-app`              | Manager              | —                                            |
| `admin-app`                | Admin                | `ops dashboard`                              |
| `support-agent-app`        | Support Agent        | `support app`, `agent app`                   |
| `supplier-app`             | Supplier             | —                                            |
| `dark-store-app`           | (archived)           | Split into picker-packer-app + kitchen-app   |

_Surface suffixes (2026-09):_ each canonical actor also has a `*-web` Vite UI (`buyer-web` … `admin-web`, 9 total,
ports 5173–5181) and a `*-mobile` Expo app (9 total; **buyer-mobile is a real product UI**, others remain shells). Suffix rule: `-app` = TS domain shell (only `buyer-app` and
`delivery-app` remain; other shells + `ad-platform` removed 2026-08), `-web` = browser UI, `-mobile` = Expo.
