# EV Fleet Transition Plan

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Regulatory mandates, TCO analysis, and phased transition strategy for converting WerOne's delivery fleet to electric vehicles.

---

## Regulatory Drivers

| Jurisdiction | Mandate | Effective | Impact |
|-------------|---------|-----------|--------|
| Haryana | No new ICE vehicle registrations for NCR fleets | Jan 1, 2026 | All new rider vehicles in Gurgaon must be EV |
| Delhi | No ICE 2-wheelers permitted | Apr 1, 2028 | 21-month fleet refresh cycle |
| Karnataka Gig Act | ₹0.50/delivery welfare fee (EVs eligible for lower rate) | Jul 2026 (HC order) | Operating cost differential narrows |
| Central Govt | FAME III subsidy expected | FY27 (anticipated) | Capex reduction for 2W EV purchases |
| India EV policy | 30% EV penetration target for delivery fleets by 2030 | National target | Long-term compliance trajectory |

**Initial scope:** Gurgaon NCR (WerOne's launch city, covered by Haryana mandate).

---

## TCO Analysis: EV vs ICE (2-Wheeler Delivery Fleet)

| Cost Component | Petrol (ICE) | EV (Battery Swap) | EV (Fixed Charge) |
|----------------|-------------|-------------------|-------------------|
| Purchase price | ₹65,000-80,000 | ₹85,000-1,20,000 (excl. subsidy) | ₹85,000-1,20,000 |
| FAME/state subsidy | — | ₹15,000-25,000 | ₹15,000-25,000 |
| Net vehicle cost | ₹65,000-80,000 | ₹65,000-95,000 | ₹65,000-95,000 |
| Fuel/energy per km | ₹1.50-2.00 | ₹0.40-0.60 (swap) | ₹0.30-0.50 (charge) |
| Maintenance per km | ₹0.30-0.40 | ₹0.10-0.15 | ₹0.10-0.15 |
| **TCO per km** | **₹1.80-2.40** | **₹0.70-1.00** | **₹0.50-0.80** |
| Daily range (km) | 80-120 | 60-80 (per swap) | 80-120 (per charge) |
| Refuel/recharge time | 5 min | 2 min (swap station) | 3-4 hours |

**Source:** Industry benchmarks (Blinkit/Zepto fleet data, Ola Electric, SUN Mobility)

### TCO Savings per Rider per Month

| Metric | ICE | EV (Swap) | EV (Charge) |
|--------|-----|-----------|-------------|
| Daily distance | 80 km | 80 km | 80 km |
| Operating cost/day | ₹168 | ₹68 | ₹52 |
| Operating cost/month (26 days) | ₹4,368 | ₹1,768 | ₹1,352 |
| **Monthly savings vs ICE** | — | **₹2,600** | **₹3,016** |

---

## Battery Swap vs Fixed Charging

### Decision Factors

| Factor | Battery Swap (Recommended) | Fixed Charging |
|--------|---------------------------|----------------|
| **Downtime** | ~2 min at swap station | 3-4 hours charging |
| **Capital cost** | Lower (battery leased) | Higher (battery purchased) |
| **Range anxiety** | Low — instant top-up | High — must plan charging |
| **Infrastructure** | Swap stations every 3-5 km | Charging points at dark stores + home |
| **Partners** | SUN Mobility, Battery Smart, RACEnergy | Ather Grid, Tata Power, Statiq |
| **Best for** | Delivery fleets with continuous operation | Fixed-shift riders with depot parking |
| **WerOne recommendation** | **Primary model for riders** | **Secondary for dark store depot charging** |

**Rider economics:** Swap model reduces upfront cost (battery-as-a-service at ₹1.5-2.5/swap). Riders pay per swap, not per kWh — predictable cost.

---

## Implementation Phases

### Phase 1 — Pilot (MVP, Gurgaon launch)

| Action | Timeline | Details |
|--------|----------|---------|
| Partner with swap provider | Pre-launch | SUN Mobility / Battery Smart — negotiate fleet rate |
| Identify 3-5 swap station locations | Launch + 30 days | Near dark store clusters + rider concentration zones |
| EV-only rider onboarding | From Day 1 | All new riders in Gurgaon must use EV (Haryana mandate) |
| Depot charging at 1 pilot dark store | Launch + 60 days | 5-10 slow chargers for overnight depot charging |
| Telemetry: track vehicle type per rider | Day 1 | Add `vehicleType` field to rider profile and dispatch |

### Phase 2 — Scale (Multi-city, 2027)

| Action | Timeline | Details |
|--------|----------|---------|
| EV-first across all new cities | City launch | Delhi NCR, Bangalore, Mumbai — EV-only for new riders |
| Dark store depot charging network | Phase 2+ | 10-20 chargers per store for fleet + rider charging |
| Fleet telemetry service (dedicated) | Phase 2 | Track vehicle type, fuel, mileage per rider per trip |
| TCO comparison dashboard | Phase 2 | Per-city EV vs ICE cost comparison for ops team |
| Compliance reporting | Phase 2 | Haryana/Delhi transport dept reporting automated |

### Phase 3 — Full Transition (2027-2028)

| Action | Timeline | Details |
|--------|----------|---------|
| ICE retirement program | Jan 2028 | Buyback existing ICE 2Ws from riders leaving fleet |
| 100% EV fleet in all NCR cities | Apr 2028 | Aligned with Delhi ICE ban deadline |
| Charging depot planning tool | Phase 3 | ML-based charging DemandForecast per dark store |
| Battery health monitoring | Phase 3 | Predictive maintenance for swap station batteries |

---

## Fleet Telemetry Service

A lightweight service (or admin-app module) to track vehicle compliance.

### Data Model

```typescript
interface RiderVehicle {
  riderId: string;
  vehicleType: 'EV' | 'PETROL' | 'CNG' | 'DIESEL';
  evSubType?: 'SWAP' | 'FIXED_CHARGE';
  registrationNumber: string;
  batteryCapacity?: number; // kWh, for EVs
  swapProvider?: string;
  lastSwapDate?: Date;
  complianceStatus: 'COMPLIANT' | 'NON_COMPLIANT' | 'PENDING';
  city: string;
  registeredAt: Date;
}
```

### Dashboard Metrics (admin-app Fleet Ops Console)

| Metric | Purpose |
|--------|---------|
| EV fleet % per city | Regulatory compliance tracking |
| Avg TCO per km per vehicle type | Cost optimization |
| Swap station utilization | Capacity planning |
| CO2 reduction estimate | Sustainability reporting |
| Compliance score per city | Green/yellow/red flagging |

---

## Cost & Incentives

| Item | Est. Cost | Notes |
|------|-----------|-------|
| Swap station partnership | Variable (per-swap fee) | ₹1.5-2.5 per swap, rider-paid or subsidized |
| Depot charger installation | ₹30,000-50,000 per point | 5-10 per dark store |
| Rider EV purchase subsidy | ₹15,000-25,000 per vehicle | FAME III + state subsidies (pass-through to rider) |
| Compliance reporting system | 2-3 sprints | Fleet telemetry service |

---

## Risks & Mitigation

| Risk | Impact | Mitigation |
|------|--------|------------|
| Swap station density insufficient | Rider downtime, range anxiety | Deploy depot charging as fallback; help riders identify routes with swap coverage |
| EV purchase cost deters riders | Rider supply constraint | Negotiate fleet purchase discounts; battery-as-a-service (no upfront cost) |
| Battery degradation in high-usage delivery | Increased swap frequency | SLA with swap provider for minimum battery health (80%+ capacity) |
| Regulatory change (mandate reversed or delayed) | Over-investment in EV infrastructure | Phase 1 pilot limits exposure; depot chargers dual-use (riders + store operations) |

---

## References

- Haryana Aggregator Rules 2026 — Clean Fuel Mandate
- Delhi EV Policy 2026 — No ICE 2W from Apr 2028
- FAME III Subsidy Framework (anticipated FY27)
- SUN Mobility / Battery Smart fleet partnership benchmarks
- Blinkit/Zepto EV fleet transition data (industry reports, 2025-2026)
- EMO Energy NEXO: 25% energy savings in dark stores
