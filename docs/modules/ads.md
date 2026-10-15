# ads Module

**Last Updated:** 2026-10-14  
**Status: Implemented**  
**Package:** `@faltu/modules/ads`
· **Mount:** `/ads`

## Overview

ETERNAL_SPLIT retail media (Zomato ads shape). Campaigns bid on a store's
product; relevance caps the bid so a paid slot cannot outrank an organic result.

## Where the counters live

This module owns no counters. Impressions and clicks are emitted onto
`faltu.analytics`; the Flink SQL jobs in `infra/flink/` dedupe them and write
Redis. `GET /ads/rank` reads those keys through an injected reader.

| Job | Redis key pattern |
| --- | --- |
| `02-ads-dedupe.sql` | `faltu:ads:count:{campaignId}:{impression\|click}` |
| `03-ads-recon.sql` | `faltu:ads:recon:{campaignId}:{impression\|click}` |

## Ranking

```
score = bidPaisa × min(relevance, 1)
relevance = click / impression      (0 when impressions are absent)
```

A zero-relevance campaign scores 0 at any bid. Redis unreachable degrades to
bid-only ordering with all scores 0 — the route never 500s.

## Files

`packages/modules/ads/src/` — routes, service, test.

## Composition rule

Redis access and the analytics sink are injected by the monolith. This package
imports only `@faltu/db` and `@faltu/utils` — no sibling module (ADR-013).

Money is integer paisa (ADR-005). No billing lives here: the campaign row is the
contract, settlement is a deliberate later concern.
