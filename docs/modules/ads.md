# Ads module

**Status:** Partial
**Package:** `@faltu/modules/ads`
**Mount:** `/ads`

## Scope

Campaign CRUD, impression/click event acceptance, and paid-campaign ranking.
Campaign bids use integer paisa. Only ACTIVE campaigns are ranked.

## Counter behavior

`POST /ads/events` returns `202` and dispatches its event asynchronously.
In the monolith, the event callback best-effort increments
`faltu:ads:count:{campaignId}:{impression|click}` directly in Redis and also
attempts to emit the event to Redpanda when the bus is enabled.

There is no Flink deployment, SQL job, deduplication consumer, or reconciliation
job in the repository. The direct Redis increment is not durable or
idempotent: duplicate requests can increment more than once, and a Redis
failure can lose a counter. Treat these counters as approximate operational
signals, not audited billing or campaign-settlement evidence.

## Ranking

```
score = bidPaisa × min(click / impression, 1)
```

A campaign with no impressions has zero relevance. If Redis is unavailable,
ranking falls back to bid ordering with zero scores and does not fail the
request.

## Boundaries

Redis and the optional analytics event sink are injected by the monolith.
This package imports only `@faltu/db` and `@faltu/utils` (ADR-013).
No ad billing or settlement is implemented here.
