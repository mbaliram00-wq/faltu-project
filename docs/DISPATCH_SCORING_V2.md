# Dynamic Dispatch Re-optimization — R4

> **Status:** Design proposal **Last Updated:** 2026-07-20 **Priority:** MEDIUM — improves dispatch quality by adapting
> scoring weights to real-time conditions **Infrastructure delta:** Requires moving scoring logic to Delivery Matching
> Service (see [CONTEXT.md](CONTEXT.md#dispatch-vs-delivery-matching-boundary))
>
> **⚠️ Boundary note:** Per the canonical service boundary (CONTEXT.md), rider scoring lives in Delivery Matching, not
> Dispatch. This proposal's logic (dynamic weights, ETA scoring, load tracking) should be implemented in
> [DELIVERY_MATCHING.md](DELIVERY_MATCHING.md), not in Dispatch. Dispatch orchestrates batches but does NOT compute
> scores. References to `apps/backend/dispatch-go/` here are aspirational — the scoring service is `delivery-matching/`.

## Problem

Current dispatch scoring uses static weights (Proximity 40%, Rating 25%, Acceptance 20%, Load 15%) that never change:

1. **Static weights**: During surge (dinner rush), proximity should weigh MORE than rating. At 3 AM, acceptance rate
   matters more than proximity.
2. **Simple load tracking**: `currentOrderId ? 1 : 0` — doesn't capture riders with batched orders.
3. **Distance-only proximity**: Doesn't account for ETA (traffic, road network).
4. **No surge awareness**: Same scoring at 2 PM (idle fleet) and 8 PM (peak demand).

## Design: Dynamic Weight Adaptation

### Dynamic Weight Calculation

Weights shift based on three real-time signals:

| Signal | Source | Effect | | --- | --------|--------|--------| | Surge factor | Dynamic Pricing Service (consumes
SurgeEvent from Dispatch, sets multiplier) | During surge, PROXIMITY weight increases 1.5× | | Fleet utilization |
Available riders / total riders | When fleet is tight, LOAD weight doubles | | Time of day | Server clock | Late night
(11PM-6AM): ACCEPTANCE_RATE weight increases |

### Formula

```
surgeWeight = surgeFactor > 0.7 ? 1.5 : 1.0
fleetWeight = fleetUtilization > 0.8 ? 2.0 : 1.0
hourWeight = (hour >= 23 || hour < 6) ? 1.5 : 1.0

adjustedWeights = {
    PROXIMITY:       base.PROXIMITY * surgeWeight,
    RATING:          base.RATING / surgeWeight,
    ACCEPTANCE_RATE: base.ACCEPTANCE_RATE * hourWeight,
    LOAD:            base.LOAD * fleetWeight,
}
// Then normalize to sum to 1.0
```

### Load Tracking Enhancement

Replace `currentOrderId ? 1 : 0` with actual count from DispatchMatch:

```sql
SELECT COUNT(*) FROM dispatch_matches
WHERE rider_id = ? AND status = 'assigned'
AND created_at > now() - interval '30 minutes'
```

### ETA Scoring (Phase 2)

Replace raw distance with predicted ETA from Logistics service:

```go
eta, err := s.logistics.GetETA(ctx, riderLoc, storeLoc)
// Score: 0 for ETA < 5min, linear to 1 for ETA > 20min
```

### Implementation

The changes are additive to the existing `service.go` — no new endpoints or infrastructure needed. The
`computeRiderScore` function gains a `surgeFactor` and `fleetUtilization` parameter, and the `autoMatchRider` method
fetches these signals before scoring.

### Blast Radius

| Affected | Impact | | --- | ----------|--------| | `apps/backend/dispatch-go/service.go` | Add dynamic weight
calculation, update `computeRiderScore` signature | | `apps/backend/dispatch-go/repository.go` | Add
`countActiveOrders(riderId)` query | | `docs/DISPATCH_ENGINE.md` | Update scoring documentation |
