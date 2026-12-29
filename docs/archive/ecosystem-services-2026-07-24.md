# Ecosystem Services — B2B Supply Chain & Quick Commerce

**Last Updated:** 2026-07-24
**Status:** Historical

> The [Food and Grocery service guide](../ECOSYSTEM_SERVICES.md) supersedes this July 2026 proposal.
> Its service ports, business lines, targets and feature suggestions carry no implementation or launch approval.
> See [implementation status](../IMPLEMENTATION_STATUS.md) and the [API contract](../API.md).


> Faltu's ecosystem services extend beyond food delivery into restaurant supply (Zomato Hyperpure / Swiggy Assure) and
> quick commerce (Blinkit / Instamart). These services share the underlying delivery infrastructure while maintaining
> independent operations.

## B2B Supply Chain Service (:3021)

### Problem

Restaurants need reliable, traceable ingredient supply. The traditional Indian supply chain is fragmented, opaque, and
unreliable. Faltu's B2B service (like Zomato Hyperpure or Swiggy Assure) provides a tech-enabled procurement platform.

### Business Model

- Restaurants order ingredients via B2B app or web portal.
- Faltu sources from farmers/producers, warehouses in regional hubs, and delivers to restaurant doorsteps.
- Revenue: margin on ingredient cost (typically 15-25%).

### Architecture

```
Restaurant (B2B App)
    │
    ▼
B2B Supply Chain Service (:3021)
    │
    ├─ Catalog Management — SKU registry, supplier price lists
    ├─ Order Management — Minimum order quantity, delivery windows
    ├─ Inventory Forecasting — ML DemandForecast per SKU per restaurant
    ├─ Warehouse Management — Stock levels, expiry tracking, FIFO picking
    ├─ Route Optimization — TSP solver for delivery to multiple restaurants
    └─ Settlement — Invoice generation, payment terms (net 7/14/30)
          │
          ▼
Shared delivery infrastructure (Dispatch, Logistics, Notification)
```

### Data Model

| Entity | Key Fields | Persistence | | --- | --------|-----------|-------------| | `suppliers` | id, name,
lead_time_days, rating | PostgreSQL | | `sku_catalog` | id, supplier_id, name, unit, price, moq | PostgreSQL | |
`restaurant_inventory` | restaurant_id, sku_id, stock_level, reorder_point | PostgreSQL + Redis | | `b2b_orders` | id,
restaurant_id, items[], total, delivery_window, status | PostgreSQL | | `forecast` | sku_id, date, predicted_qty,
confidence | PostgreSQL (ML output) |

### Key Invariants

- Pricing must be lower than restaurant's current supplier cost (or value must be clear).
- Delivery windows are strict (e.g., 6-8 AM daily). Late delivery is a SLA violation.
- Perishable items have expiry tracking. Near-expiry items are discounted or donated.

## Quick Commerce Service (:3022)

### Problem

Consumers want essentials delivered in 10 minutes, not 2 hours. Faltu Quick Commerce (like Blinkit or Instamart)
operates a separate dark-store fleet optimized for high-velocity stock-keeping units (SKUs).

### Architecture

```
Buyer App (Quick Commerce tab)
    │
    ▼
Quick Commerce Service (:3022)
    │
    ├─ Separate Catalog — Essentials-focused (2000-3000 SKUs per dark store)
    ├─ Separate Inventory — Dedicated Redis DECR pool for qcom dark stores
    ├─ Separate Picker Pool — QCom pickers are faster, smaller picklists (3-5 items)
    ├─ Shared Delivery Matching — Same rider network, different priority queue
    └─ Shared Payout — Same settlement pipeline for rider earnings
          │
          ▼
Shared dispatch, logistics, notification infrastructure
```

### Differences from Food Delivery

| Aspect | Food Delivery | Quick Commerce | | --- | --------|---------------|----------------| | Picklist size | 5-15
items | 3-5 items | | Pick time target | < 4 min | < 2 min | | Store type | Restaurant kitchen | Dark store (2000+ SKUs)
| | Inventory complexity | Menu items, daily specials | Packaged goods, expiry-managed | | Rider priority | Normal |
High (10-min promise) | | Surge pricing | Applicable | Less frequent (essentials) |

### Dark Store Sizing

| Metric | Per Dark Store | | --- | --------|----------------| | SKU count | 2000-3000 | | Store size | 2000-3000 sq ft
| | Picker count (peak) | 8-12 | | Orders per day | 500-1500 | | Delivery radius | 2-3 km |

### Inventory Replenishment

```
Supplier → Regional Warehouse → Dark Store (daily replenishment)
```

- Stock levels monitored in real-time via Redis DECR.
- Reorder triggered when stock < min_threshold.
- Replenishment orders batched and optimized for warehouse picking.
- Stockout < 1% target.

## Cross-Ecosystem Dependencies

| Shared Service | Used By B2B | Used By QCom | Integration | | --- |
| ---------------|-------------|--------------|-------------| | Delivery Matching | Yes (different surge weights) | Yes
(higher priority) | Shared service, different scoring weights per domain | | Logistics | Yes (route-optimized) | Yes
(nearest-rider) | Shared | | Notification | Yes | Yes | Shared | | Payout | Yes (Partner) | Yes (rider) | Shared
settlement pipeline | | Analytics | Yes | Yes | Separate metrics per domain | | Support | Yes | Yes | Shared ticket
system | | Fraud Detection | Yes (payment fraud) | Yes (inventory fraud) | Shared anomaly models |

---

## New Ecosystem Services (Recommended 2026 — See Build Order in ECOSYSTEM_FUTURE_PROOF.md)

See [ECOSYSTEM_FUTURE_PROOF.md](../ECOSYSTEM_FUTURE_PROOF.md) for full build order and priority rationale.

### Phase 2 — Foundation: Voice Service (:3029) *(Phase 2 — in-app voice only; phone-call gated)*

In-app voice session management. Phone-call (SIP/PSTN) ordering is gated behind `FEATURE_VOICE_PHONE_CALL` + signed telco partner agreement.

| Scope | Phase | Default | Gate |
|---|---|---|---|
| In-app mic (Whisper + platform TTS) | Phase 2 | Enabled | None |
| Phone-call (Deepgram + ElevenLabs + SIP) | Phase 3 | Disabled | `FEATURE_VOICE_PHONE_CALL` flag + telco agreement |

- Session lifecycle: create VoiceSession on mic tap, track turns, end on session timeout
- In-app surface only: on-device Whisper STT, platform TTS (`expo-speech`)
- Fallback orchestration: local Qwen3-8B → GPT-4o-mini → keyword parser → escalate
- Integration: AI Gateway (:3027) for intent classification
- Shared across shopping (A.4) and support (B.4) surfaces
- Phone-call additions when gate opens: Deepgram for STT, ElevenLabs for TTS, Plivo/Twilio for SIP trunking

**Architecture:**

```
Mic (in-app) → Voice Service (:3029) → AI Gateway (:3027) → Cart/Order/Search/Services
    │ owns: sessions, turns, cost
    │ delegates: intent classification to AI Gateway
    ▼
PostgreSQL (voice_sessions, voice_turns)
```

### Phase 3 — Growth: Retail Media — Ad Platform (:3035) *(build after 100K+ orders/month)*

Self-serve advertising platform for FMCG brands. Industry: ₹4,900 Cr ad revenue in FY26 across top 3 QC platforms. 15%
of Blinkit's revenue.

- Sponsored product placements (search, category, cart injection)
- Brand shelf / premium visibility packages
- Push notification ads
- Real-time ROAS dashboard (net-price basis, not MRP — avoids 40-60% overstatement trap)
- Billing: CPC (₹2-₹22) + CPM (₹120-₹850)

### Phase 3 — Growth: Supplier Portal / App

Dedicated mobile app for B2B supply chain suppliers. Industry benchmark: Zomato Hyperpure ₹1,840 Cr/qtr (+93% YoY).
Inventory management, order tracking, price lists, settlements, multi-language.

### Phase 5 — Defense: Fraud Detection ML (:3023) *(build counters in MVP, full ML later)*

4-layer fraud detection:
- Device integrity (GPS spoofing, app cloners, emulators)
- Behavioral anomaly (delivery time outliers)
- Network analysis (fraud rings via device overlap)
- Inventory discrepancy correlation

### Phase 2 — Foundation: Compliance Service (:3034) *(pulled forward — Karnataka HC order + Central Rules)*

- FSSAI compliance: expiry display, weight accuracy, batch tracking, recall management
- CCPA anti-dark-pattern audit console for checkout flows
- Gig worker compliance: Karnataka welfare fee (₹0.50/delivery 2W), Haryana, Delhi rules
- AIS 140 VLTD: vehicle tracking + panic button
- EV fleet transition tracking per state mandate

### Phase 4 — Scale: Pharmacy Delivery Module (:3032) *(requires regulatory budget)*

10-minute medicine delivery. OTC market ₹47K→₹98K Cr by 2030 (13% CAGR). Licensed pharmacist, prescription validation,
cold chain. Caution: high regulatory complexity, AIOCD opposition.

### Phase 4 — Scale: Micro-Kitchen Operations (:3033) *(start with restaurant aggregation, not owned kitchens)*

10-minute food delivery. Industry: Zepto Cafe ₹1,000 Cr (700% YoY), Blinkit Bistro 45 kitchens. Start with Swiggy
Bolt-style restaurant aggregation (asset-light) before building owned kitchens.

### Phase 5 — Defense: Subscription & Loyalty Service (:3030) *(lowest priority — Blinkit leads without one)*

Zepto tried 3 models, killed 2. Only build with cross-ecosystem bundling (food + grocery + B2B). Cashback/rewards >
delivery fee discounting. Invite-only exclusivity > blanket offers.

### Phase 5+ (Defer): ONDC Gateway (:3036) *(only 22% seller activation — regulatory checkbox, not revenue)*

ONDC protocol adapter. Only 167K of 760K registered sellers actively transact. Build only if regulatory requirement
arises.
