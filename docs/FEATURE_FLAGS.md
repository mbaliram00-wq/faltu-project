# Feature Flags & Experimentation System

**Last Updated:** 2026-08-05  
**Status: Partial** — Stage 5 **lite** runtime: `GET /config/flags` + Postgres source-of-truth, % rollout, user/cohort targeting, 60s local cache (see [modules/config.md](./modules/config.md)). Full design below remains target.

> Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md) · [STAGE5_CHECKLIST.md](./STAGE5_CHECKLIST.md)

**Cross-reference:** [AB_TESTING.md](AB_TESTING.md), [Experiment Service (:3030)](ARCHITECTURE.md#discovery-10-services)

---

## Stage 5 lite (shipped)

| Piece | Behavior |
| --- | --- |
| HTTP | `GET /config/flags`, `GET /config/flags/:key` (JWT); `PATCH /config/flags/:key` (admin) |
| Defaults | Code defaults in `@faltu/modules/config` (`reorder`, `add_items_after_checkout`, …) |
| Source of truth | `FeatureFlag` table (Postgres): `enabled`, `killSwitch`, `rolloutPercentage`, `userIds`, `cohorts`, `devices`, `geoAreas`, `afterDate` |
| Hot path | Redis key `werone:flags` → JSON map of key → `boolean` or `{ enabled, killSwitch? }` (legacy emergency layer — still wins) |
| Local cache | In-process 60s TTL on DB rows; invalidated on admin write **and via Redis pub/sub** (`werone:flags:invalidate`) — cross-process coherence |
| Kill switch | `killSwitch: true` forces `enabled: false` |
| Rollout | `rolloutPercentage` 0–100, bucketed by consistent hash (`key:userId` FNV-1a); no userId + partial rollout → off |
| Targeting | `userIds` allowlist, `cohorts` allowlist, `devices` allowlist (`ctx.device`), `geoAreas` (haversine circles, `ctx.geo`), `afterDate` auto-enable — all bypass rollout |
| Fail-open | Missing/bad Redis or DB → defaults |
| Client | `listFlags` / `getFlag` / `updateFlag` on `@faltu/api-client` (admin); **`@faltu/feature-flags` SDK** for apps — `createFeatureFlagClient({ baseUrl, headers })` → `isEnabled(key, ctx)` with server-identical local evaluation (killSwitch → afterDate → userIds → cohorts → devices → geoAreas → rollout FNV-1a), 60s list cache, `refresh()`, admin `patch(key, body)`; reads need an auth token header |
| Admin UI | admin-web flags panel |
| Enforcement | Monolith injects `isFeatureEnabled` into cart / order / dispatch / catalog (see [modules/config.md](./modules/config.md)) |

Targeting eval order (FEATURE_FLAGS.md): killSwitch → afterDate → userIds → cohorts → devices → geoAreas → rolloutPercentage → enabled.
Admin `PATCH /config/flags/:key` accepts `devices` (string[]) and `geoAreas` (`[{lat, lng, radiusKm}]`, radius 0–5000km); enforcement passes `FlagEvalContext` (`device`/`geo`) where request-scoped.

---

## Design Principles

1. **Feature flags are not experiments.** A flag controls visibility (on/off/targeted). An experiment measures causal impact with a primary metric. Flags are permanent or semi-permanent; experiments are temporary.
2. **Kill switches are first-class.** Every feature flag has a kill-switch path that disables the feature instantly without code deploy.
3. **Flag evaluation is fast and available.** Flag reads must never block on a remote call — local cache with async refresh.
4. **Staged rollout, not big bang.** All non-trivial features go through: 1% → 10% → 25% → 50% → 100%.

## Architecture

### Flag Storage

Flags are stored in **Redis** (hot path) with **PostgreSQL** (source of truth). Redis provides sub-millisecond reads; PostgreSQL provides durable storage and query capability for admin UI.

| Store | Purpose | TTL |
|---|---|---|
| Redis (hash) | Flag evaluation — all services read from Redis | 60s local cache, pub/sub for invalidation |
| PostgreSQL | Source of truth — Admin app writes here | Persistent |
| Local (in-memory) | Per-process cache, refreshed async | 60s with background refresh |

### Flag Schema

```typescript
interface FeatureFlag {
  key: string;                    // "new-checkout-flow"
  description: string;            // "Staged rollout of redesigned checkout"
  owner: string;                  // Team or engineer responsible
  status: 'active' | 'inactive' | 'expired';
  rollout: {
    percentage: number;           // 0-100
    targeting?: {
      userIds?: string[];         // Explicit user allowlist
      cohorts?: string[];         // Cohort-based (e.g. "beta_testers")
      countries?: string[];       // Geo-targeting
      deviceTypes?: string[];     // "ios", "android", "web"
    };
    afterDate?: string;           // ISO date — auto-enable after this date
  };
  killSwitch: boolean;            // True = force-disable regardless of rollout
  createdAt: string;
  updatedAt: string;
}
```

### Flag Evaluation Flow

```
Service (e.g. Order :3002)
  │
  ├── Read from local cache (in-memory, < 1μs)
  │     └── Miss? → Read from Redis (< 1ms)
  │           └── Miss? → Read from PostgreSQL (fallback, < 10ms)
  │
  ├── Evaluate targeting rules (local, no I/O)
  │     ├── Percentage roll: consistent hash(userId) % 100 < percentage
  │     ├── Explicit allowlist: userId in targeting.userIds
  │     ├── Cohort check: user.cohort in targeting.cohorts
  │     └── Geo/device: match against request metadata
  │
  └── Return true/false
```

### Cache Invalidation

When a flag is updated via Admin app:
1. Write to PostgreSQL (source of truth)
2. Publish invalidation event to Redpanda: `flag:updated:{key}`
3. All services consume the event and refresh their local cache
4. Redis TTL handles missed events (60s max staleness)

### Kill Switch Semantics

A `killSwitch: true` flag **always** evaluates to `false`, regardless of rollout percentage or targeting. This is the emergency path for production incidents.

```
killSwitch → force-disable (no evaluation)
  │
  └── Alert triggered: "Feature {key} killed by switch"
       └── Slack notification to owner + SRE
```

## Experiment Service (:3030)

### Experiments vs Feature Flags

| Dimension | Feature Flag | Experiment |
|---|---|---|
| **Goal** | Control feature visibility | Measure causal impact |
| **Duration** | Days to permanent | Hours to weeks |
| **Metrics** | None required | Primary metric + guardrail metrics |
| **Variants** | On/Off | 2+ (control + treatment) |
| **Assignment** | Percentage or targeting | Random (consistent hash) |
| **Analysis** | Manual | Automated (frequentist/Bayesian) |
| **Cleanup** | Remove old code path after stable | Archive variant after decision |

### Experiment Flow

```
1. Define hypothesis + primary metric (in Admin app)
2. Configure variants (A = control, B = treatment)
3. Set sample size (power analysis) and duration
4. Experiment service assigns users consistently (hash(userId) % 100)
5. Analytics service logs exposure + outcome events
6. At experiment end: automated analysis with significance threshold
7. Decision: ship winning variant or discard both
```

## Integration with A/B Testing

See [AB_TESTING.md](AB_TESTING.md) for the full experimentation workflow. Feature flags provide the runtime toggle; the A/B testing framework provides the statistical engine.

## Client SDK

All apps consume flags via `@faltu/feature-flags`:

```typescript
import { useFeatureFlag } from '@faltu/feature-flags';

function CheckoutButton() {
  const { enabled, isLoading } = useFeatureFlag('new-checkout-flow');

  if (isLoading) return <LoadingSkeleton />;
  if (!enabled) return <LegacyCheckoutButton />;

  return <NewCheckoutButton />;
}
```

The SDK:
- Reads from local cache (in-memory, refreshed every 60s)
- Falls back to last-known-good if Redis is unavailable
- Logs flag evaluation to analytics for experiment attribution
- Never blocks rendering — shows loading skeleton until first evaluation

## Operational Playbook

| Scenario | Action |
|---|---|
| Feature causing errors | Flip kill switch → deploy hotfix → remove flag code |
| Canary shows latency regression | Drop canary percentage to 0% → investigate |
| Experiment inconclusive | Extend duration or increase sample size |
| Flag no longer needed | Archive in Admin app → remove code references → delete flag after 7 days |

## Reference

- [AB_TESTING.md](AB_TESTING.md): Experimentation framework
- [ARCHITECTURE.md](ARCHITECTURE.md): Service topology
- [ANALYTICS_INSTRUMENTATION.md](ANALYTICS_INSTRUMENTATION.md): Event taxonomy for experiment metrics
