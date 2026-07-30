# Dispatch Engine Architecture

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> **Boundary:** Dispatch is the fleet orchestration layer — it groups orders into batches and triggers Logistics Service
> for rider matching. Dispatch does NOT perform rider assignment or compute scores itself. See [CONTEXT.md](CONTEXT.md#dispatch-vs-delivery-matching-boundary)
> for the canonical Dispatch vs Delivery Matching boundary. Scoring logic lives in Delivery Matching
> ([DELIVERY_MATCHING.md](DELIVERY_MATCHING.md)); DISPATCH_SCORING_V2.md explores future research and is not canonical.

The Dispatch Engine orchestrates the batch-matching lifecycle: collecting unassigned orders, grouping them into
optimised batches, triggering the Logistics Service for rider proximity matching, and monitoring fleet telemetry.

## Core Components

### 1. Dispatch Orchestrator

The primary state machine loop that drives the matching process.

- **Tick Rate**: 30 seconds (configurable via Redis key `dispatch:tick_rate` or PostgreSQL `system_config` table).
- **Scope**: Monitors orders in `Confirmed`, `Preparing`, and `ReadyForPickup` states without an assigned rider.
- **Workflow**:

  1. Fetches candidate orders from PostgreSQL.
  2. Groups orders into batches via the `BatchingEngine`.
  3. Triggers the Logistics Service (`/v1/logistics/batch-match`) to perform candidate ranking and final assignment.

### 2. Batching Engine

Optimizes rider utilization by grouping multiple orders into a single delivery trip.

- **Invariants**:
  - **Max Batch Size**: 3 orders.
  - **Vendor Constraint**: Orders in a batch MUST originate from the same `vendorId`.
  - **Spatial Constraint**: Max deviation of 2.0 km between delivery points.
  - **Capacity Constraint**: Max 15 items total per batch (rider payload limit).

### 3. Eagle Eye (Monitoring & Intelligence)

Real-time demand and fleet visualization layer.

- **Demand Clustering**: Aggregates pending orders into 1km sectors (sector keys derived from lat/lng with 2 decimal
  places).
- **Surge Detection**: Triggered when a sector's intensity exceeds 70% (threshold: 8 orders per sector).
- **Intervention**: Automatically publishes critical alerts to Redpanda (`alert:safety`) consumed by the Notification
  service when demand outstrips the available idle fleet.

## Data Flow

```mermaid
sequenceDiagram
    participant OS as Order Service
    participant DO as Dispatch Orchestrator
    participant BE as BatchingEngine
    participant LS as Logistics Service
    participant RC as Redis (NearestRiderCache)

    DO->>OS: Fetch unassigned orders (Confirmed/Ready)
    OS-->>DO: Return order list
    DO->>BE: Create optimized batches
    BE-->>DO: Return OrderBatch[]
    DO->>LS: POST /v1/logistics/batch-match (Batch IDs)
    LS->>RC: Fetch idle riders in proximity (H3 kRing)
    RC-->>LS: Rider locations
    LS->>LS: Rank candidates (Distance + ETA)
    LS->>OS: Update Order (riderId assigned)
```

### 4. AI Dispatch Engine (Locus Research)

Machine learning dispatch engine adapted from Locus production (180+ constraints, $320M+ savings across 360+
enterprises):

- **Dispatch allocation**: ML model assigns orders to riders based on capacity, time windows, skills, geography, and
  priority tiers — not just distance
- **Continuous optimisation**: Sense-Decide-Execute-Learn cycle. Re-optimises routes in real time as conditions change
  (new orders, cancellations, traffic).
- **Constraint processing**: 180+ variables evaluated simultaneously — vehicle capacity, Rider shift hours, hub
  throughput, road restrictions, live traffic, weather
- **Performance**: sub-5-minute optimisation at 5,000+ orders; 66% faster planning cycles; 45% improvement in fleet
  utilisation
- **Scalability**: API-first; integrates with WMS/OMS/ERP without replacing existing stack

### 5. Fleet Management Integration (SuiteFleet/Fynd Pattern)

Unified fleet management across in-house riders and third-party couriers:

- **Multi-carrier orchestration**: in-house riders preferred by default, fallback to third-party couriers
  (Uber/Delhivery/Shadowfax) based on SLA and cost rules
- **Real-time assignment**: order-to-rider allocation within seconds using proximity + capacity + SLA priority
- **Live fleet dashboard**: all riders plotted on interactive map with status (idle/on-delivery/returning), ETA to next
  drop, and utilisation metrics per zone
- **Performance analytics**: rider scorecards (on-time delivery, fuel efficiency, route compliance, Buyer rating,
  speeding incidents)
- **Shift & roster management**: auto-generated delivery schedules based on SLA windows, Rider availability, vehicle
  capacity, and delivery density

### 6. Advanced Routing Capabilities (SpireStock/Lynxo Research)

| Capability            | Description                                                                                                                                                                                                                       | Source         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Weather-aware routing | Auto-adjusts for monsoon flooding, heatwaves, seasonal detours. Pre-positions alternate paths for known vulnerable stretches.                                                                                                     | SpireStock     |
| EV fleet readiness    | Analyses route feasibility for electric vehicles (range, load, terrain, charging infrastructure). Tracks battery, charging schedules, TCO vs diesel.                                                                              | SpireStock     |
| Autonomous AI agents  | Route Optimisation Agent: continuously adjusts for traffic/weather (20-35% time reduction). Dark Store Location Agent: identifies optimal dispatch hotspots. Surge Pricing Agent: adjusts delivery fees based on demand/capacity. | Lynxo          |
| Predictive ETAs       | ML-powered arrival predictions (179 models globally) replacing distance-based estimates. Learns from historical traffic patterns per route/zone/day.                                                                              | Routific/Locus |
| Monsoon contingency   | Integration with weather alert data. Proactive alerts before vehicles enter flood-prone zones. Dynamic route plan adjustment.                                                                                                     | SpireStock     |

### 7. Rider Management & Safety

- **Performance scoring**: automated scorecards with visible-to-rider incentives. Metrics: on-time delivery, fuel
  efficiency, route compliance, Buyer rating, speeding incidents.
- **Safety enforcement**: license validity alerts (30 days before expiry), drive-hour limits, mandatory vehicle
  inspection checklists before trip start.
- **EV readiness**: route feasibility analysis for electric vehicles (range, load, terrain, charging proximity). Battery
  tracking, charging schedules, TCO comparison.
- **Rest stop network** (Project Ashray pattern): dedicated air-conditioned rest points with water, charging, washrooms,
  first-aid. Accessible to delivery workers across all platforms.

### 8. Batching Engine Enhancements

Current hard limit of 3 orders per batch. Research shows allowing slightly longer lead times (12→20 min) enables order
bundling with **50%+ fulfillment cost savings**:

| Strategy             | Max Batch | Lead Time | Cost/Order Impact | Complexity                                      |
| -------------------- | --------- | --------- | ----------------- | ----------------------------------------------- |
| Current (aggressive) | 3         | 10-12 min | Baseline          | Low                                             |
| Balanced             | 5         | 15-18 min | -20-30% lower     | Medium                                          |
| Efficiency-max       | 8         | 20-25 min | -40-50% lower     | High (requires demand forecasting + ML routing) |

- Introduce dynamic batch sizing based on real-time demand density, rider availability, and SLA tolerance
- Remove hard `vendorId` constraint for non-perishable items (allow multi-vendor batches within same zone)
- Spatial constraint remains 2.0 km max deviation

## State Invariants

- **Atomic Assignment**: A rider cannot be assigned to more than one active batch simultaneously.
- **Hyperlocal Scope**: Riders are matched based on proximity to the `vendorId` location, never globally.
- **Fail-Safe**: If the automated orchestrator is disabled (Redis `dispatch:auto_dispatch: false`), orders must be
  manually assigned via the Admin Dashboard.
