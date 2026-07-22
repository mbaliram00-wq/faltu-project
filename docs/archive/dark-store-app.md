# Dark Store App (Chef / Kitchen Manager)

**Last Updated:** 2026-07-18

The dark store app for kitchen operations -- previously shared with picker workflow (now split into dedicated
[picker-packer-app](../apps/picker-packer-app.md) and [kitchen-app](../apps/kitchen-app.md)). This app is in transition: the kitchen
cooking workflow is migrating to kitchen-app, and pick/pack is migrating to picker-packer-app. Once both migrations are
complete, this app will be decommissioned.

> **Status:** DEPRECATED. All new development should target picker-packer-app or kitchen-app.

**Cross-cutting references:** [CRASH_REPORTING.md](../CRASH_REPORTING.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[SECURITY.md](../SECURITY.md) · [API_VERSIONING.md](../API_VERSIONING.md)

---

## Architecture

| Aspect          | Choice                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| Package         | `apps/dark-store-app` (deprecated -- see migration note above)                                            |
| Framework       | Expo / React Native                                                                                       |
| Navigation      | Native stack (single-task focused)                                                                        |
| Data Fetching   | RTK Query (`@faltu/api`)                                                                                  |
| Real-time       | Firestore `onSnapshot` for incoming orders                                                                |
| Auth            | Firebase Auth (phone OTP)                                                                                 |
| Crash Reporting | Sentry -- see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                                 |
| API Version     | `Accept-Version: 2026-07-01`                                                                              |
| Key Packages    | `@faltu/ui`, `@faltu/api`, `@faltu/types`, `@shopify/flash-list`, `expo-image`, `react-native-reanimated` |

Separate apps exist for:

- [picker-packer-app](../apps/picker-packer-app.md) -- picklist, barcode scanning, packing, rider handoff
- [kitchen-app](../apps/kitchen-app.md) -- restaurant kitchen KDS with station routing and multi-aggregator queue
- [manager-app](../apps/manager-app.md) -- Manager oversight, inventory, team scheduling

See [DARK_STORE_OPS.md](../DARK_STORE_OPS.md) for operational procedures.

---

## Key Screens

| Screen          | Route                | LEE States                                                                             |
| --------------- | -------------------- | -------------------------------------------------------------------------------------- |
| Incoming Orders | `Incoming`           | `WSkeleton` for order cards, `WErrorState` on fetch failure, `WEmptyState` "No orders" |
| Picklist        | `Picklist/{orderId}` | `WSkeleton` for item list, `WErrorState` on load failure                               |
| Packing         | `Packing/{orderId}`  | `WSkeleton` for verification, `WErrorState` on save failure                            |
| Inventory Check | `Inventory`          | `WSkeleton` for stock rows, `WErrorState` on fetch failure                             |
| Break / Status  | `Status`             | `WSkeleton` for shift summary                                                          |

---

## Picker Lifecycle

```
Idle ---> Order assigned (STORE_ACCEPTED)
              |
         Picking (scan items by zone)
              |
         All picked? --NO--> Report shortage
              |
             YES
              |
         Packing (verify + pack)
              |
         READY_FOR_PICKUP
              |
         Back to idle (or next order)
```

See [ORDER_STATE_MACHINE.md](../ORDER_STATE_MACHINE.md) for the full state graph.

---

## Picklist Generation

Picklists are zone-sorted by store layout to minimize walking distance. The Picklist Service generates optimized
Picklists:

```
Store Layout:
+----------+----------+----------+
|  Zone A  |  Zone B  |  Zone C  |
| (Produce)| (Dairy)  | (Dry)    |
+----------+----------+----------+
|  Zone D  |  Zone E  |  Zone F  |
|(Beverage)| (Frozen) | (Snacks) |
+----------+----------+----------+

Picklist Output:
1. Zone B (Dairy) -- Milk, Yogurt
2. Zone A (Produce) -- Vegetables
3. Zone F (Snacks) -- Chips, Dip
-> One pass through store, no backtracking
```

---

## App-Specific Patterns

### Barcode Scanning

- Scan product barcode to verify pick
- Audio feedback: success beep, error buzz
- Visual confirmation: green checkmark overlay on scanned item

### Shortage Handling

When an item is physically out of stock despite system showing inventory:

1. Picker taps "Out of Stock" on item
2. System checks if substitution available
3. If yes: suggest substitute (picker confirms or rejects)
4. If no: mark item as `INSUFFICIENT_STOCK`
5. Order updated to `PARTIAL_STOCK`, Buyer notified
6. Inventory discrepancy logged for investigation

### Slot Contention

- Two pickers cannot pick in the same store zone simultaneously
- Redis lock per zone: `slot:lock:{storeId}:{zoneId}`
- Picker sees: "Zone B is occupied -- start with Zone C"
- Lock auto-releases after 5 min (picker inactive timeout)

### Hyperlocal Sourcing (Amazon India Research)

Farm-to-dark-store model adapted from Amazon India (70% of produce sourced within 200 km, 16,000+ farmers):

- **Collection Centre model**: local procurement hubs within 50-200 km of dark stores. First quality gate, cold chain
  initiation.
- **Light Processing Centres**: sorting, grading, cleaning, pre-packaging within hours of harvest.
- **Cold chain never breaks**: ambient (22C), chilled (0-4C), frozen (-18C) zones maintained across all facilities.
- **Farmer partnership**: local teams build trust; payment within 4 hours; dedicated cultivation programmes.
- **AI DemandForecast**: real-time signals (weather, seasonality, trends) flow into inventory pre-positioning.
- **Freshness guarantee**: "Harvested today, delivered in minutes."

Integration: Supplier Management module (`/v1/suppliers`) tracks farmer partners, collection centre schedules, quality
scores, and cold chain telemetry.

### Layout Optimisation (VolRep-MILP Research)

Shelf-level inventory allocation and Picklist optimisation based on VolRep-MILP framework:

- **Multi-Objective MILP** optimising: volumetric shelf utilisation, inventory balance, demand-priority-weighted
  replenishment
- **Results**: shelf utilisation 62-68% -> 85%, picker time -20-30%, fill rate >99.5%
- Solve time: <5 seconds (PuLP-CBC branch-and-bound)
- **Implementation**: Run layout optimisation nightly; output is zone reconfiguration recommendations

**Storage Location Assignment (SLAP) Best Practices**:

- Class-based: fast-moving SKUs nearest to dispatch zone (A/B/C classification)
- Correlated storage: items frequently ordered together stored in adjacent shelves
- Dynamic reassignment: quarterly re-warehousing based on evolving demand patterns

### Site Selection (MILP Lagrangian Research)

Algorithmic dark store location framework based on academic research:

- **MILP + Lagrangian relaxation**: Branch-and-Bound Integrated approach achieves 2% gap from theoretical upper bound
- **Multi-resolution grid**: 10x10 coarse -> 4x4 refined search, 2-opt TSP for delivery route validation
- **Decision rules**:
  1. Delivery density first, rent second
  2. Multiple small Dark Stores > larger automated Dark Stores
  3. Allowing 12->20 min lead time enables order bundling -> 50%+ fulfilment cost savings
  4. Rent-to-revenue ratio <5% target, >8% at risk

### Workforce Management (Emotional Wage Research)

Dark store workforce retention framework based on academic research (35% annual turnover benchmark):

- **Emotional wage components**: recognition (public skill badges), fairness (transparent task allocation), autonomy
  (shift preference), flexibility (self-serve shift swaps)
- **Shift design** (forward-rotating only): max 4 consecutive night shifts, micro-breaks every 2 hours, predictable
  schedules 2 weeks in advance
- **Training**: VR-based onboarding (40% faster ramp-up), gamification, peer mentoring
- **AI scheduling** (Legion pattern): 96% employee match rate, 13X ROI reported
- **KPIs**: order accuracy, pick speed (sec/item), on-time dispatch %, waste %, throughput per labour hour

### Infrastructure Cost Model

Dark store CAPEX and unit economics framework (Rs 25-80L per store all-in):

| Cost Category                          | Tier-1 Metro | Tier-2          | Tier-3          |
| -------------------------------------- | ------------ | --------------- | --------------- |
| Fit-out (racking, refrigeration, CCTV) | Rs 10-18L    | Rs 7-12L        | Rs 5-8L         |
| Rent deposit (3-12 months)             | Rs 6-20L     | Rs 3-8L         | Rs 1-3L         |
| Monthly rent (1,500-2,500 sqft)        | Rs 1.5-5L    | Rs 0.8-2L       | Rs 0.2-0.6L     |
| Monthly staffing (6-12 pickers + mgr)  | Rs 2-4L      | Rs 1.5-3L       | Rs 1-2L         |
| Monthly ops (packaging, utilities)     | Rs 0.5-1L    | Rs 0.3-0.8L     | Rs 0.2-0.5L     |
| **Total monthly burn**                 | **Rs 4-9L**  | **Rs 2.6-5.8L** | **Rs 1.4-3.1L** |
| Orders/day needed for breakeven        | 600-700      | 400-500         | 250-350         |

**Rent-to-revenue threshold**: >8% = contribution margin at risk, <5% = healthy. **Payback periods**: QC dark store
10-20 months, manual dark store 12-24 months, automated Dark Store 3-5 years.

### SLA Timers

- Order acceptance: 90s (server-side enforcement)
- Picking completion: 4 min target per order
- Visual countdown on every active order card
- Neon red (#FF073A) background flash at 30s remaining

---

## Notifications

| Trigger            | Channel      | Display                            |
| ------------------ | ------------ | ---------------------------------- |
| New order assigned | FCM + in-app | Order card with item count + timer |
| Zone available     | In-app       | "Zone B is free" alert             |
| Rider arrived      | In-app       | "Rider at pickup point"            |
| Shortage flag      | In-app       | Item discrepancy form              |
| Break reminder     | In-app       | After 4h of continuous picking     |

---

## Testing

- Picklist generation with mocked store layouts
- Barcode scanning flow (success + failure)
- Slot contention with concurrent picker simulation
- Shortage handling and substitution logic

## Build

```bash
pnpm eco dev dark-store

eas build --platform ios --profile production
eas build --platform android --profile production
```

**Env vars:** See [ENV.md](../ENV.md). `EXPO_PUBLIC_USE_MOCK` controls mock mode for development.
