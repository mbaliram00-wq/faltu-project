# Dark Store Site Selection Strategy

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Data-driven approach for selecting dark store locations, optimizing SKU assortment, and determining store viability thresholds. References: Darkstori Huff's Gravity Model, MILP optimization, DBSCAN clustering.

---

## Core Question

> Where should WerOne place its next dark store to maximize order density while minimizing delivery time?

The answer determines whether the store reaches viability threshold (600-700 orders/day at ₹400+ AOV) within 3 months.

---

## Site Selection Algorithm

### Phase 1 — Heat Mapping (MVP)

Use demand proxies to identify high-potential zones:

| Data Source | Purpose | Accessibility |
|-------------|---------|---------------|
| Census population density | Baseline demand per sq km | Open data |
| Household income (per capita) | AOV prediction | Govt surveys + real estate data |
| Competing store locations | Saturation detection | Manual audit |
| Existing delivery order heatmap | Proof of demand | WerOne's own order data |
| Pincode-level e-commerce penetration | QC readiness | Industry reports |

**Scoring:**

```
ZoneScore = w1 × PopulationDensity + w2 × AvgIncome + w3 × OrderDensity
            + w4 × (1 - CompetitorDensity) + w5 × QCReadiness
```

Weights calibrated against existing dark store performance data (once available).

### Phase 2 — DBSCAN Clustering

Group demand points (buyer addresses) into clusters. Each cluster is a candidate dark store zone.

```python
# DBSCAN identifies natural demand clusters
# eps = 2 km (delivery radius)
# min_samples = 100 (minimum daily orders to justify store)

clusters = DBSCAN(eps=2000, min_samples=100).fit(buyer_locations)
```

**Output:** Geographic cluster boundaries, order volume per cluster, centroid coordinates.

### Phase 3 — Huff's Gravity Model

Predict which store a buyer will order from, given multiple stores within delivery radius.

```
P(ij) = (S_j^α / D_ij^β) / Σ_k (S_k^α / D_ik^β)

Where:
  P(ij) = probability buyer i chooses store j
  S_j   = size/attractiveness of store j (SKU count)
  D_ij  = distance from buyer i to store j
  α, β  = calibrated parameters (α=1, β=2 typical for QC)
```

**Use case:** When adding a new store, predict how it will split demand with existing stores. Avoid cannibalization.

### Phase 4 — MILP Optimization

Mixed Integer Linear Programming for multi-store network planning.

```text
Minimize:   Σ Σ (D_ij × X_ij) + Σ (C_j × Y_j)
           i j                     j

Subject to:
  - Each demand point assigned to ≤1 store
  - Store capacity (orders/day) not exceeded
  - Delivery SLA (≤10 min) maintained
  - Budget: total stores ≤ N
  - Y_j ∈ {0,1} (binary: open store j or not)
  - X_ij ∈ {0,1} (binary: assign demand i to store j)

Where:
  D_ij = delivery distance i→j
  C_j  = operational cost of store j
  X_ij = assignment variable
  Y_j  = store open variable
```

**Reference:** Raj, Das & Sawik (2026) — MILP for dark store resilient portfolio optimization. Gap < 2% from optimal.

---

## Store Viability Thresholds

| Metric | Unviable | Sub-scale | Viable | Optimal |
|--------|----------|-----------|--------|---------|
| Orders/day | < 300 | 300-600 | 600-1,000 | 1,000+ |
| AOV | < ₹300 | ₹300-400 | ₹400-550 | ₹550+ |
| Rent/revenue ratio | > 8% | 5-8% | 3-5% | < 3% |
| Contribution margin | Negative | Breakeven | 5-10% | 10%+ |
| Payback period | Never | 20+ months | 10-20 months | < 10 months |

**Reference:** Industry benchmarks (Blinkit, Zepto Q4 FY26 disclosures, Equirus report)

### Viability Formula

```
Daily Contibution = (Orders × AOV × GrossMargin) - FixedCosts
FixedCosts = Rent + Staff + Utilities + Technology

Store is viable if:
  DailyContibution > 0
  AND
  Break-even within 20 months
```

---

## SKU Assortment Strategy

### Pareto Principle for QC

| SKU Category | % of SKUs | % of Orders | Strategy |
|-------------|-----------|-------------|----------|
| **Velocity A** (top 20%) | 20% | 80% | Always in stock, auto-reorder, wide delivery radius |
| **Velocity B** (next 30%) | 30% | 15% | Seasonal adjustment, demand-forecasted |
| **Velocity C** (bottom 50%) | 50% | 5% | Long-tail, store-specific, rotate quarterly |

**Benchmark:** Blinkit 80% of orders from 30% of shelf space.

### Per-Store Assortment Tuning

```typescript
interface StoreAssortment {
  storeId: string;
  skuList: {
    skuId: string;
    velocityTier: 'A' | 'B' | 'C';
    minStock: number;
    maxStock: number;
    reorderPoint: number;
    seasonal: boolean;
    localDemandScore: number;  // Derived from local order history
  }[];
}
```

| Feature | Effect |
|---------|--------|
| **Fishbone aisle layout** | 20% reduction in pick walk distance |
| **Velocity A nearest pack station** | 35% pick time reduction (Blinkit 90s → 55s) |
| **Cold-chain zone sizing** | Energy cost optimization |
| **Batch picking zones** | Collision detection for multi-picker stores |

---

## Expansion Order

### Tier 1 Cities (MVP → Phase 2)

| City | Dark Stores | Priority | Rationale |
|------|-------------|----------|-----------|
| Gurgaon NCR | 5-10 (MVP) | 🔴 Critical | Launch city, Haryana EV mandate |
| Bangalore | 10-20 | 🟡 Phase 2 | High density, Karnataka gig law |
| Mumbai | 15-25 | 🟡 Phase 2 | Highest density, premium demand |
| Delhi | 10-15 | 🟡 Phase 2 | Metro density, Delhi EV policy |
| Hyderabad | 5-10 | 🟢 Phase 3 | Telangana gig law active |
| Pune | 5-8 | 🟢 Phase 3 | Growing QC market |
| Chennai | 5-8 | 🟢 Phase 3 | Conservative expansion |

### Tier 2 Cities (Phase 3+)

| Criteria | Threshold |
|----------|-----------|
| Population | > 1M |
| Per capita income | > ₹3L/year |
| E-commerce penetration | > 15% |
| QC competitor presence | ≤ 2 major players |
| Expected orders/day per store | > 300 (adjusted for density) |

**China benchmark:** 70%+ of new flash warehouse growth in lower-tier cities. India expected to follow similar pattern.

---

## Build Order

| Phase | Capability | Tool/Method |
|-------|-----------|-------------|
| MVP | Manual site selection | Heat map from census + competitor audit |
| Phase 1 | Order density heatmap | In-house order data + clustering |
| Phase 2 | DBSCAN cluster identification | Automated from buyer location data |
| Phase 3 | Huff's Gravity Model | Store DemandForecast |
| Phase 3 | MILP network optimization | Store placement + capacity planning |
| Phase 4 | Continuous re-optimization | Weekly re-tuning based on demand signals |

---

## References

- Raj, Das & Sawik (2026): MILP for dark store resilient portfolio optimization
- Darkstori: Huff's Gravity Model + DBSCAN for site selection
- UrbanLogistics AI: MILP PuLP-based optimization (2% gap)
- OpenGeoDemand: OSM + economic census (4 model types)
- Meller & Gue (2009): Fishbone layout reduces travel distance ~20%
- Blinkit: 80% orders from 30% shelf space, 90s→55s pick time via layout
- Zepto: Store viability thresholds from UDRHP Q4 FY26
- Equirus Report Jul 2026: 48% store expansion, 6,500 dark stores
- Bernstein Jul 2026: 8,500 profitable dark stores by FY30
