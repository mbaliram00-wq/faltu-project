# Delivery Matching Service

**Last Updated:** 2026-08-05
**Status: Partial** — multi-factor RiderScore + H3 nearest-rider live in `@faltu/modules/dispatch` (matching.ts, h3-index.ts); Hungarian batch solver live (`batch.ts`, brute-force-verified); 500ms peak-window collector live (`collector.ts` — peak-gated buffer, Hungarian flush, admin `POST /dispatch/batch/flush`, ops peak override `PATCH /dispatch/batch/peak`). **Valhalla ETA seam live** (`@faltu/modules/eta` — road ETA via `VALHALLA_URL`, haversine fail-open; server itself external).

> Target / design document. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Multi-factor rider scoring and assignment engine. Owns the Delivery Time Equation and optimizes for the critical path.

## Delivery Time Equation

```
Delivery Time = Max(Assignment Delay + First Mile, Prep Time) + Last Mile
```

The Delivery Matching Service minimizes `Assignment Delay + First Mile + Last Mile` by scoring every available rider and
selecting the optimal match.

## Scoring Model

### Rider Score Components

| Factor | Weight | Data Source | Description | | --- | --------|--------|-------------|-------------| | ETA to store |
0.35 | Logistics Service | Time to reach store from current location (First Mile) | | ETA to Buyer | 0.25 | Logistics
Service | Time from store to Buyer (Last Mile) | | Surge multiplier | 0.15 | Dynamic Pricing Service | Higher surge =
lower score (cost optimization) | | Rider rating | 0.10 | Ratings Service | Higher rating = higher score | | Time since
last assignment | 0.10 | Dispatch Service | Fairness: prefer riders who waited longer | | Store familiarity | 0.05 |
Dispatch Service | Rider has delivered from this store before |

```
Final Score = Σ(weight_i × normalized_factor_i)
```

### Normalization

Each factor is normalized to [0, 1] using min-max scaling across the candidate pool:

```
normalized = 1 - (value - min) / (max - min)
```

For ETA: lower is better → normalized = `1 - (eta - minEta) / (maxEta - minEta)`

## Assignment Algorithm

```
Input: order { storeId, storeLat, storeLng, items[] }
Output: { riderId, score, eta }

 1. Serviceability Service → get store serviceability coverage area (GeoHash)
 2. Location Ingestion → kRing nearest riders within coverage area
 3. Filter: exclude riders with status != 'active' or last_ping > 30s ago
 4. For each candidate rider:
      a. Compute ETA to store via Logistics Service
      b. Compute ETA to Buyer (store → Buyer) via Logistics Service
      c. Fetch surge multiplier from Dynamic Pricing Service
      d. Fetch rider rating from Ratings Service
      e. Compute final score using weighted model
 5. Sort candidates by score (descending)
 6. Select top candidate → send dispatch offer
 7. Start 60s acceptance timer
      ├─ On accept → mark rider 'busy', notify store/picker
      └─ On timeout → select next candidate, penalize rider score
```

**Live:** timeout penalty = `dispatch:penalty:{riderId}` counter (24h TTL) written by
`penalizeOnTimeout` on offer expiry; `getPenaltyCount` feeds it back into
`scoreCandidates` as −0.05 per timed-out offer (floored at 0). Escalation when no
rider scores > 0.5 after the radius expansion — including an empty or
data-less pool (neutral 0.5 is not a good match) — fires `escalateToOps` and
appends to the capped Ops log (`GET /dispatch/escalations`, newest-first, cap 50); ops close the loop via idempotent `POST /dispatch/escalations/:id/resolve` (actor + optional note) or one-shot `POST /dispatch/escalations/:id/reassign` (force-assign to a chosen rider — via the shared `assignOrder` primitive — then auto-resolve; rejects already-resolved escalations).

## Batch Optimization

During peak hours (defined by Dynamic Pricing Service — live predicate: surge multiplier ≥ 1.5, injectable `isPeakHour`), the matcher switches to batch mode:

- Collect all unassigned orders in a 500ms window (live: `collector.ts` `createBatchCollector`).
- Solve assignment as a minimum-weight bipartite matching problem (riders ↔ orders) — live: Hungarian (`batch.ts` `solveBatchAssignment`), greedy nearest-first fallback when the candidate pool exceeds 100 riders.
- Offers are withheld during peak (`createOffers` returns `[]` and enqueues); flush assigns directly via `assignOrder`.
- Ops surface (admin): `GET /dispatch/batch/status` · `POST /dispatch/batch/flush` · `PATCH /dispatch/batch/peak` (override knob).
- `autoAssignPacked` (auto-dispatch flag path) remains greedy; peak batching applies on the offer path.

## Scoring Thresholds

| Condition | Action | | --- | -----------|--------| | No rider with score > 0.5 | Expand kRing radius by 1. If still
none, trigger escalation to Ops. | | Rider score < 0.2 | Rider is not dispatched unless no other option exists. | | All
riders have ETA to store > 5 min | Delivery cannot hit 10 min. Notify buyer of extended ETA before order placement. | |
Surge multiplier > 2.0 | Apply dynamic delivery fee. Notify buyer of surge pricing before confirmation. |

## Data Model

### `rider_scores` (Redis, TTL: 60s)

```
rider:{riderId}:score → { score: 0.85, etaToStore: 120, etaToCustomer: 180, surgeMultiplier: 1.2 }
```

### `assignment_log` (PostgreSQL)

| Column | Type | Notes | | --- | --------|------|-------| | id | UUID | PK | | order_id | UUID | | | rider_id | UUID |
| | score | FLOAT | Final score at time of assignment | | factors | JSONB |
`{ etaToStore: 120, etaToCustomer: 180, rating: 4.5, surge: 1.2 }` | | batch_mode | BOOLEAN | Was this assigned via
batch optimization? | | accepted | BOOLEAN | Rider accepted? | | acceptance_ms | INTEGER | Time to accept | | created_at
| TIMESTAMPTZ | |

## Performance Targets

| Metric | Target | | --- | --------|--------| | Assignment latency (normal) | < 200ms p95 | | Assignment latency
(batch) | < 500ms p95 | | Acceptance rate | > 90% | | False assignment (rider rejects) | < 5% | | Score freshness | <
30s from rider location change |
