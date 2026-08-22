# Dynamic Pricing Engine

**Last Updated:** 2026-08-05
**Status: Partial** — rule-based surge multiplier live (`GET /dispatch/surge`; demand/supply × peak × rain, cap 3.0) feeding Delivery Matching + fee itemization live at checkout (surge applied to city delivery fee, components persisted on Order: `deliveryFeePaisa` charged, `surgeMultiplier`, `surgeFeePaisa` uplift; skipped when fee free). Weather feed live (`WEATHER_FEED_URL` Open-Meteo-compatible rain read, fail-open → dry). ML model ❌.

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> ML-based surge pricing and delivery fee optimization. Inspired by DoorDash's DeepRed engine and Uber's surge pricing.
> Adjusts delivery fees in real-time based on supply/demand imbalance, competitor pricing, and inventory pressure.

## Surge Detection Model

### Input Features

| Category | Feature | Source | Update Frequency | | --- | ----------|---------|--------|-----------------| | Demand |
Open order count per zone per 5min | Order Service | Real-time | | Demand | Search volume per zone | Search Service |
Real-time | | Supply | Available riders per zone | Location Ingestion | Real-time | | Supply | Available pickers per
store | Picker Service | Real-time | | Time | Hour of day, day of week, holiday flag | Calendar | Static | | Weather |
Rain, temperature, AQI | Weather API | Hourly | | Competition | Estimated competitor delivery fee | Web scraping |
Hourly | | Inventory | Stockout rate per zone | Inventory Service | 5 min |

### Surge Threshold

```
surge_multiplier = base_fee × max(1.0, demand_supply_ratio × time_decay × weather_factor)

Where:
  demand_supply_ratio = active_orders / max(available_riders, 1)
  time_decay = peak_hour_multiplier (lunch: 1.2, dinner: 1.5, late_night: 1.3)
  weather_factor = rain > 10mm ? 1.3 : 1.0
```

### ML Model (Stage 2+)

Replace rule-based threshold with gradient-boosted tree (XGBoost/LightGBM):

```
Features → XGBoost Regressor → predicted_surge_multiplier
Training data: historical orders + surge outcomes + demand/supply snapshots
Retraining: weekly
```

## Fee Structure

| Fee Component | Base | Surge-applied | Description | | --- | ---------------|------|---------------|-------------| |
Delivery fee | ₹20 | `base × surge_multiplier` | Paid to rider | | Platform fee | ₹5 | `base` | Faltu revenue | | Surge
fee | ₹0 | `base × (surge_multiplier - 1)` | Additional rider incentive | | Peak time fee | ₹10 | Applied if surge > 1.5
during known peak hours | Separate from surge for transparency |

**Example:** Base fee ₹35. Surge multiplier 1.8. Total: ₹20 × 1.8 + ₹5 + ₹10 = ₹51.

## Pre-Computation Strategy

Surge multipliers are pre-computed per store zone and cached for 5 minutes:

```
1. Every 5 minutes, compute surge for all active zones
2. Store in Redis: surge:{zoneId} → { multiplier: 1.8, validUntil: timestamp }
3. On checkout, read surge from Redis (sub-millisecond)
4. If Redis miss → compute on-the-fly (slow path, < 50ms)
```

## Consumer Transparency

```
Checkout screen:
  Delivery fee: ₹20
  Surge fee:    ₹16 (due to high demand)
  Platform fee: ₹5
  Peak time:    ₹10
  ─────────────────
  Total fees:   ₹51
```

- Surge is always itemized. Never hidden.
- Buyer sees surge warning before entering checkout.
- If surge > 2.0, buyer must confirm they accept the surge fee.

## API

```
GET /v1/pricing/surge?zoneId=gurgaon-zone-a
  → { multiplier: 1.8, validUntil: "2026-07-17T14:05:00Z", driversAvailable: 12, openOrders: 28 }

GET /v1/pricing/estimate?storeId=store_abc&lat=28.4595&lng=77.0266
  → { deliveryFee: 51, breakdown: { base: 20, surge: 16, platform: 5, peak: 10 }, eta: 8 }
```

## Performance Targets

| Metric | Target | | --- | --------|--------| | Surge computation (batch) | < 30s for all zones in a city | | Surge
cache hit rate | > 99% | | ML inference latency (per zone) | < 10ms | | Model retraining | Weekly | | Price change
notification to buyer | Before checkout confirmation |

## Failure Modes

| Failure | Impact | Mitigation | | --- | ---------|--------|------------| | ML model unavailable | No surge computed |
Fall back to rule-based threshold. | | Weather API down | Weather factor = 1.0 (no adjustment) | Log error, continue
with stale data for max 1h. | | Competitor price scraper fails | No competitor signal | Exclude feature from model.
Model degrades gracefully. | | Surge multiplier spikes > 3.0 | Buyer outrage | Hard cap at 3.0. Ops can override per
zone. |
