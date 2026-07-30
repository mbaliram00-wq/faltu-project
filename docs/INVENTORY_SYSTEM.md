# Hyperlocal Inventory System

**Last Updated:** 2026-07-25
**Status: Partial**

> **Stage 1 HTTP:** `GET /inventory/:storeId/:productId` returns `{ available, reserved }` from `StockSlot` aggregates.
> Internal `reserve()` exists in the module but is **not** exposed as HTTP. Domain design below includes Planned
> hyperlocal reservation / FEFO flows. Live: [API.md](./API.md), `packages/modules/inventory/`.
> Tests: [TEST_CATALOG.md](./TEST_CATALOG.md) · Errors: [ERROR_HANDLING.md](./ERROR_HANDLING.md).

## Data Model

### 1. Master vs. Local

- **MasterProduct**: Authoritative record for product metadata (name, image, category, unit).
- **Product (Mirror)**: Local instance of a MasterProduct within a specific dark store. Contains `stockCount` and local
  `price` overrides.

### 2. Synchronization

The `SyncEngine` handles propagation of Master changes to local mirrors.

- **Sync Rule**: If `syncEnabled` is `true` on the local Product, updates to Master metadata (except price) are
  automatically propagated.
- **Overrides**: Price is typically managed locally or protected from master sync to allow for regional surge pricing.

## Intelligence & Replenishment

### 1. Inventory Analyzer

A background service that predicts stockouts based on real-time sales velocity.

- **Velocity Calculation**: Analyzes sales over the trailing 6 hours.
- **Stockout Prediction**: `hoursLeft = stockCount / velocityPerHour`.
- **Replenishment Thresholds**:
  - **CRITICAL**: < 1 hour remaining.
  - **URGENT**: < 2 hours remaining.
  - **NORMAL**: < 4 hours remaining.
- **Safety Net**: A replenishment request is triggered if stock falls to 5 units, regardless of velocity.

### 3. Demand Forecasting ML (SARIMA-XGBoost Research)

Hybrid forecasting model adapted from academic research (14.1% MAPE, 150ms inference, ₹47.11 Cr annual savings on
100-store network):

- **Model**: SARIMA captures seasonality (hour-of-day, day-of-week, month); XGBoost handles promotions, weather, events,
  and trend breaks
- **Inference**: 150ms per SKU-store combination — lightweight enough for real-time replenishment decisions
- **Weather covariates**: temperature, rainfall, humidity reduce forecast error by 12-15%. Integration with
  OpenWeatherMap or IMD API.
- **Features**: historical sales (28-day sliding), calendar events (festivals, paydays), platform promotions, competitor
  pricing signals, real-time search trends
- **Output**: predicted demand per SKU per store for next 1/3/7/14-day horizons
- **Fallback**: when ML model confidence <70%, use trailing 7-day moving average
- **Integration**: Forecast Service (`/v1/forecast`) called by Replenishment Engine on configurable cadence (hourly for
  A-items, daily for B/C-items)

### 4. RFID & Computer Vision Inventory Tech

Multi-modal inventory accuracy stack based on industry convergence (RFID $13.9B→$24.3B market, 11.8% CAGR):

| Technology                     | Accuracy              | Best For                                | Cost/Store             | Maturity         |
| ------------------------------ | --------------------- | --------------------------------------- | ---------------------- | ---------------- |
| RFID item-level tags           | 99.5%+                | High-value FMCG, apparel, electronics   | ₹2-5L (tags + readers) | Production-ready |
| CV expiry date reading         | 99.9% (Zepto-OmniEye) | Dairy, packaged food (FSSAI compliance) | ₹1-3L (cameras + edge) | Production-ready |
| Smart shelves (weight sensors) | 95%+                  | Heavy staples (rice, flour, oil)        | ₹3-8L                  | Emerging         |
| AI Vision + RFID fusion        | 99.9%+                | Full-store inventory (converged)        | ₹5-12L                 | Pilot stage      |

**Implementation priority**:

1. CV expiry date reading on all packaged SKUs (FSSAI mandate risk — Swiggy Instamart 9 notices Jul 2026)
2. RFID for high-value categories (apparel, electronics — enables 10-min return/exchange)
3. Smart shelves for heavy staples (reduces manual counting labour)
4. Full-store AI vision (when CAPEX permits; pilot in top-10 stores first)

### 5. Supplier Management & Hyperlocal Sourcing

Integration with partner-app farmer partnership model (sourcing patterns documented in archived dark-store-app):

- **Supplier tiers**: Direct farm partners (payment within 4 hours, 70% within 200 km), Supplier backup via wholesale (local
  APMC/mandi), national Supplier fill-in via distribution
- **Quality gates**: Collection centre (first pass), Light Processing Centre (cleaning + grading), dark store receiving
  (final check)
- **Cold chain telemetry**: temperature sensors per zone per facility; breach → automatic quality hold + batch
  investigation
- **Rejection analytics**: track rejection rate by supplier → root-cause → farmer education to reduce waste over time

### 2. Picking State Machine

- **Locked Stock**: When an order is in the `PICKING` state, the required stock is logically reserved.
- **Shortage Handling**: If a picker finds a product is physically out of stock despite the system showing inventory,
  the order is updated to `PARTIAL_STOCK` and the Buyer is notified.

## Critical Invariants

| Invariant | Enforcement | | | --- | --- | --- | | **storeId isolation** | Every query to the Inventory service MUST
carry a `storeId`. Global inventory checks are forbidden. | | **Zero Overselling** | Stock checks happen twice: once at
cart addition and once at order placement (atomic transaction). | | **Master-Local Sync** | Shared metadata changes in
`MasterProduct` must never overwrite local stock counts or replenishment settings. | | **Audit Log** | Every stock
decrement must be linked to an `orderId` or a `waste_reason_id`. |
