# Dark Store Operations & Picker Workflow

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> WerOne's delivery promise depends on picker efficiency. This document covers dark store layout, picker
> workflow, inventory accuracy, and slot contention.

## Picker Lifecycle

### State Machine

```
IDLE → ASSIGNED → PICKING → PACKED → BREAK
  └→ OFFLINE
```

- **IDLE:** Picker logged in, awaiting assignment.
- **ASSIGNED:** Order pushed to picker device. 90-second acceptance window (server-side timeout).
- **PICKING:** Picker moving through store collecting items.
- **PACKED:** All items bagged and placed on handoff shelf. Triggers dispatch.
- **BREAK:** Picker on scheduled break. No orders assigned.
- **OFFLINE:** Shift ended.

### Picker Service Responsibilities

The Picker service (`:3011`) owns:

1. **Picker state machine** — Track picker status, enforce state transitions.
2. **Picklist generation** — Sort items by store zone to minimize walking distance.
3. **Slot contention** — Prevent two pickers from reaching for the same shelf slot simultaneously.
4. **Assignment logic** — Assign order to nearest idle picker within the store.
5. **Product location mapping** — Store layout mapped to zones → aisles → shelves. Enables turn-by-turn picker
   navigation.

## Store Layout & Zoning

### Zone Model

```
┌─────────────── Store ─────────────────┐
│  Zone A (Essentials): A1 A2 A3 A4     │
│  Zone B (Snacks):     B1 B2 B3 B4     │
│  Zone C (Beverages):  C1 C2 C3 C4     │
│  Zone D (Home):       D1 D2 D3 D4     │
│  Zone E (Handoff):    Packing shelf    │
└────────────────────────────────────────┘
```

- Each store's layout is stored in `store_layouts` table (zone → aisle → shelf → product SKU).
- Picklist is sorted by zone to create a "shopping line" that minimizes backtracking.
- Product locations updated when store layout changes (managed by Ops team via admin-app).

### Picklist Optimization

```
Input: Order items [{sku: "A1-003"}, {sku: "C2-001"}, {sku: "B3-002"}]
Output: Sorted picklist [{sku: "A1-003", zone: "A"}, {sku: "B3-002", zone: "B"}, {sku: "C2-001", zone: "C"}]
```

- Items sorted by zone order (A → B → C → D).
- Within zone, items sorted by shelf position (left to right, top to bottom).
- Heavy items picked last (to avoid carrying them through the store).

## Inventory Accuracy

### Two-Layer Stock Model

| Layer | Technology | Use Case | | --- | -------|-----------|----------| | **Hot path** | Redis DECR | Real-time stock
deduction during picking. Sub-millisecond. | | **Source of truth** | PostgreSQL | Periodic snapshots. Financial
reconciliation. Audit trail. | | **Physical count** | Daily cycle count | Store staff count shelves, reconcile against
PostgreSQL. |

### Stock Deduction Flow

```
Order Confirmed
    │
    ▼
Picker Service → Inventory Service → Redis DECR(sku, quantity)
    │                                       │
    │                                       ├─ If DECR returns >= 0 → success
    │                                       └─ If DECR returns < 0 → INCR back → oversell error
    │
    ▼
Picker begins picking (Redis holds the reservation)
    │
    ▼
All items packed → PostgreSQL snapshot updated (batch, async)
```

### Oversell Prevention

- **Atomic Redis DECR** — Two concurrent pickers cannot both decrement the last unit.
- **Soft reservation TTL** — Redis keys have a 10-minute TTL. If picker doesn't complete picking within TTL, stock is
  released back to pool.
- **PostgreSQL reconciliation** — Every 5 minutes, a cron job snaps Redis stock back to PostgreSQL. If Redis shows
  negative for any SKU, alert Ops.

### Inventory Accuracy Metrics

| Metric | Target | Measurement | | --- | --------|--------|-------------| | Stock accuracy (Redis vs shelf) | > 99% |
Daily cycle count / total SKUs | | Oversell rate | < 0.1% | Number of oversell errors / total picks | | Picker pick
speed | < 45s per item | Time from ASSIGNED to PACKED / item count | | Inventory sync latency | < 60s | Redis →
PostgreSQL snapshot lag |

## Picker Assignment

### Assignment Algorithm

1. Order confirmed → Picker service receives event.
2. Query Redis for all pickers in store with status `IDLE`.
3. Sort by:
   - Current zone position (prefer picker nearest to order's first item).
   - Time since last assignment (fairness).
   - Picker rating (skip pickers with high error rate).
4. Push assignment to picker's device. Start 90-second acceptance timer.
5. On timeout: mark picker as `IDLE` (with penalty score), assign to next picker.
6. On reject: mark picker as `IDLE`, assign to next picker.

### Slot Contention

- Store divided into zones. Each zone has a Redis lock (`zone_lock:{zoneId}`).
- Picker acquires zone lock before entering. Release on zone exit.
- Prevents two pickers in same aisle. Especially important for narrow-aisle dark stores.

## Packer Handoff

- Completed picklist marked as `PACKED`.
- Items placed on numbered handoff shelf.
- Dispatch service notified → nearest rider assigned.
- Picker released immediately (does not wait for rider).
- Handoff shelf mapped to rider: when rider arrives, shelf number on rider's app.

## Edge Cases

| Scenario | Handling | | --- | ----------|----------| | Picker doesn't find item on shelf | Mark item as `MISSING` in
picklist. Inventory service notified for cycle count. Order either proceeds with substitution or cancels item. | |
Picker drops device | Session persists on server. New device can resume picklist mid-pick via
`GET /v1/picker/{id}/active-picklist`. | | Store layout changed mid-shift | Admin updates `store_layouts`. Active
picklists use old layout. New picklists use new layout. | | Picker injury/emergency | Ops marks picker `OFFLINE`. Active
order reassigned to next picker. | | Simultaneous slot contention | Redis zone lock serializes. Second picker waits (UI
shows "waiting for zone X"). |
