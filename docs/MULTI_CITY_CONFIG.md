# Multi-City Configuration Architecture

**Status:** Partial
**Last Updated:** 2026-11-21
**Implementation status: PARTIAL — existing city slugs only.** The current source defines the city catalogue in `DEFAULT_CITIES` (Gurgaon and Bengaluru). Redis overlays and admin `PATCH /config/cities/:slug` can update selected fields for a known slug; they do not create a city. There is no PostgreSQL-backed city registry or create/review/publish/disable lifecycle. `Store.citySlug` provides outlet-to-existing-city ownership, not city provisioning. A Bihar state default on a new Store row does **not** make any Bihar city serviceable.

**Bihar launch gate:** do not add a guessed city record or copy another city's values. The actual launch city, outlets, coordinates, operating hours, radius, fees, free-delivery threshold, SLA, capacity and support coverage require Product/Operations approval. See [issue #228](https://github.com/mbaliram00-wq/faltu-project/issues/228).

> Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Target-state architecture for governed multi-city configuration. Sections labelled as proposals below are not implemented APIs or operational settings; examples are illustrative only and must not be used as launch values.

---

## Design Principle

> **Target principle:** every city-level decision should resolve from one reviewed, versioned city configuration—not buyer input or scattered hard-coded defaults.

**Current limitation:** the city identity/catalogue still comes from code-defined `DEFAULT_CITIES`. Redis stores field overlays for those existing slugs. Adding a new city currently requires a code change; the current admin patch endpoint cannot create or publish one.

If a parameter differs between Gurgaon and Bangalore and it's not in this config, it's a bug. This applies to: delivery fees, operating hours, SLA targets, compliance rules, fleet mix, surge thresholds, and tax rates.

### Outlet ownership

Each non-default outlet must be linked to one configured city through `Store.citySlug`. Admins set the association with its real outlet coordinates using `PATCH /config/stores/:storeId/geo`. Checkout and serviceability resolve hours from the outlet's city, not the buyer's city label. Legacy stores with a null `citySlug` retain the one-outlet `defaultStoreId` compatibility path. A configured city slug without outlet coordinates is not serviceable.

---

## Config Hierarchy

```
config/
  defaults/                         ← Global defaults (applied to all cities)
    delivery.json
    operations.json
    compliance.json
    pricing.json
    slas.json

  overrides/                        ← Per-city overrides (merge on top of defaults)
    gurgaon/
      delivery.json
      operations.json
      compliance.json
      pricing.json
    bangalore/
      delivery.json
      ...
    mumbai/
      ...
```

### Merge Rules

```
city_config = deep_merge(defaults, city_override)

// Scalar values: override wins
// Arrays: override replaces entirely
// Deep objects: merged recursively
```

---

## Proposed Configuration Schema

> The interfaces and numeric examples in this section describe a target design, not the current `CityConfig` API contract. Fees, taxes, SLA targets, fleet restrictions and compliance examples are placeholders only. Finance, Legal/Compliance and Operations must approve real values before a city can be published.

### Delivery Config

```typescript
interface DeliveryConfig {
  deliveryFee: {
    minOrderAmount: Paisa;           // Minimum order for delivery (₹99)
    baseFee: Paisa;                   // Base delivery fee (₹10)
    perKmFee: Paisa;                  // Per-km charge beyond free distance (₹5)
    freeDistanceKm: number;           // Distance included in base fee (3 km)
    surgeMultiplier: number;          // Max surge multiplier (2.0x)
    surgeThreshold: number;           // Orders/min before surge triggers
  };
  codAllowed: boolean;
  maxCodAmount: Paisa;               // ₹1,000 default
  evDiscountPercent: number;          // Discount for EV deliveries (₹5)
}
```

### Operations Config

```typescript
interface OperationsConfig {
  hours: {
    open: string;                     // "06:00"
    close: string;                    // "00:00"
    peakStart: string;               // "09:00"
    peakEnd: string;                 // "11:00"
    lateNightStart?: string;         // "23:00" (for surcharge)
  };
  fleet: {
    allowedVehicleTypes: ('EV' | 'PETROL' | 'CNG')[];
    minEVPercent: number;             // 100 in Gurgaon (mandate)
    maxRiderAssignmentsPerHour: number;
  };
  dispatch: {
    assignmentAlgorithm: 'NEAREST_RIDER' | 'SCORED' | 'AGENTIC';
    maxAssignmentDelaySeconds: number;
    riderSlaTimeoutSeconds: number;   // 90
    batchOrdersEnabled: boolean;
    maxBatchSize: number;
  };
}
```

### Compliance Config

```typescript
interface ComplianceConfig {
  gigWelfareFee: {
    enabled: boolean;
    feePerRide2W: Paisa;             // ₹0.50 Karnataka
    feePerRide3W: Paisa;             // ₹0.75 Karnataka
    feePerRide4W: Paisa;             // ₹1.00 Karnataka
    paymentFrequency: 'QUARTERLY' | 'MONTHLY';
    regulatoryBody: string;          // "Karnataka Gig Welfare Board"
  };
  fssai: {
    required: boolean;
    expiryDisplayMandatory: boolean;
    weightVerificationMandatory: boolean;
    licensePerStore: boolean;
  };
  socialSecurity: {
    centralRulesEnabled: boolean;
    contributionPercentOfTurnover: number;  // 1-2%
    stateRules: string[];              // ["karnataka", "rajasthan"]
  };
}
```

### Pricing Config

```typescript
interface PricingConfig {
  surge: {
    enabled: boolean;
    baseMultiplier: number;         // 1.0
    maxMultiplier: number;          // 3.0
    decayMinutes: number;           // 30 min after surge ends
    modelType: 'RULES' | 'ML';     // Phase 1: rules, Phase 3: ML
  };
  tax: {
    gstPercent: number;             // 5% (cooked food) or 18% (groceries?)
    applicableOn: 'DELIVERY_FEE' | 'TOTAL' | 'SUBTOTAL';
  };
  platformFee: {
    enabled: boolean;
    amount: Paisa;                  // ₹3-5 platform fee
  };
}
```

### SLA Config

```typescript
interface SLAConfig {
  orderSla: {
    targetMinutes: number;          // 10
    percentile: number;             // 95
    excludesPeakHours: boolean;
  };
  operationalSlas: {
    assignmentSeconds: number;      // 60
    pickingSeconds: number;         // 180
    packingSeconds: number;         // 60
    firstMileMinutes: number;       // 3
    lastMileMinutes: number;        // 5
  };
  serviceSlas: {
    searchMs: number;               // 200
    checkoutMs: number;             // 200
    paymentMs: number;              // 200
  };
}
```

---

## Proposed Storage & Hot-Reload Design

> **Current implementation:** `packages/modules/config/src/defaults.ts` owns the built-in city list; `packages/modules/config/src/service.ts` reads/writes a Redis overlay at `faltu:city:{slug}` for a known slug. The database fallback, generic per-type key hierarchy, event bus and versioned snapshots below are proposed target-state concepts, not current capabilities.

### Redis Key Structure

```
config:{city}:{type}
config:{city}:delivery
config:{city}:operations
config:{city}:compliance
config:{city}:pricing
config:{city}:slas

// Global defaults
config:defaults:delivery
config:defaults:operations
...
```

### Loading Strategy

```typescript
async function getConfig<T>(city: string, type: string): Promise<T> {
  const cacheKey = `config:${city}:${type}`;

  // 1. Try city-specific config from Redis
  const cached = await redis.get(cacheKey);
  if (cached) return JSON.parse(cached);

  // 2. Load from DB or file and cache
  const cityOverride = await loadConfigFromDB(city, type);
  const defaults = await loadConfigFromDB('defaults', type);
  const merged = deepMerge(defaults, cityOverride);

  // 3. Cache with TTL
  await redis.set(cacheKey, JSON.stringify(merged), { EX: 3600 });

  return merged;
}
```

### Hot-Reload Mechanism

```typescript
// Admin triggers config update
PATCH /v1/system/config/:city/:type
  { "deliveryFee": { "baseFee": 1500 } }

// Service updates config via event bus
Event: config:updated { city, type, version, timestamp }

// All services listen and refresh cache
consumer.on('config:updated', ({ city, type }) => {
  await invalidateCache(city, type);
  logger.info(`Config refreshed: ${city}/${type}`);
});
```

No restart. No deploy. Config updates propagate within seconds.

---

## Proposed Config Admin (not a current route inventory)

The current backend exposes read routes for configured cities and an admin patch route for an existing slug. The create, submit-for-review, approve/publish, disable, version-history and rollback operations below are **not implemented**.

### Config Editor UI

| Section | Editable Fields | Validation |
|---------|-----------------|------------|
| Delivery | Base fee, per-km, min order, surge limits | Must be positive integers |
| Hours | Open/close, peak windows | open < close, valid format |
| Fleet | Vehicle types, EV min % | Valid enum values |
| Compliance | Welfare fees, tax rates | Not editable by non-admin |
| SLA | All time targets | Must respect: assignment < picking < total |

### Audit Trail

Every config change is logged:

```typescript
interface ConfigChangeLog {
  id: string;
  city: string;
  configType: string;
  changedBy: string;       // Admin userId
  oldValue: object;
  newValue: object;
  timestamp: Date;
  reason: string;          // Required for audit
  deployed: boolean;
  deployedAt?: Date;
}
```

### Config Promotion Workflow

```
Draft   →   Review (QA checks in staging)   →   Deploy (live)
```

Staged rollout: deploy to 10% of orders → observe SLA metrics → full rollout.

---

## Proposed Versioning & Rollback

The version-history, diff and rollback model below is not currently implemented. Do not assume that a Redis overlay has an auditable version history or an atomic rollback operation.

```typescript
interface ConfigSnapshot {
  id: string;
  city: string;
  configType: string;
  version: number;
  config: object;
  deployedAt: Date;
  deployedBy: string;
}
```

| Action | Method |
|--------|--------|
| Current active config | `GET /v1/system/config/:city/:type` |
| List versions | `GET /v1/system/config/:city/:type/versions` |
| Rollback | `POST /v1/system/config/:city/:type/rollback/:version` |
| Diff versions | `GET /v1/system/config/:city/:type/diff?from=v3&to=v5` |

Rollback is atomic — reverts the entire config type for the city.

---

## Proposed City Lifecycle (not implemented)

```
DRAFT → REVIEW → PUBLISHED → DISABLED
```

| State | Required behavior |
|-------|-------------------|
| DRAFT | Editable only by authorized city-config administrators; never serviceable and never visible as an active buyer city |
| REVIEW | Immutable review snapshot with named reviewer, timestamp and decision; edits return the record to DRAFT |
| PUBLISHED | Explicit approval makes a complete, validated configuration eligible for serviceability |
| DISABLED | Blocks new serviceability/checkout while preserving the record and audit history; active orders must drain safely |

The implementation must fail closed for unknown, incomplete, draft, review-pending or disabled city configurations. Publishing must validate timezone, integer-paisa pricing, hours, radius, SLA, real outlet associations and required operational approvals. Deactivation must not strand active orders.

---

## Build Order and Current Phase

| Phase | Component | Status / exit criteria |
|-------|-----------|------------------------|
| Existing | Built-in city definitions plus Redis field overlays | **Implemented for existing slugs only.** Not a durable city registry. |
| Existing | Outlet-to-city ownership through nullable `Store.citySlug` | **Implemented.** Binds an outlet to an already configured city; legacy default-store fallback remains. |
| 1 | PostgreSQL-backed city registry and lifecycle | **Not implemented — #228.** Add unique slug, typed configuration, status, version and audited actor/timestamps without introducing a new service. |
| 2 | Admin create/edit/review/publish/disable workflow | **Not implemented — #228.** Draft/incomplete/disabled records must not become serviceable; publication must be explicit and audited. |
| 3 | Consistent published-config resolution and cache invalidation | **Not implemented.** Catalog, serviceability, quote, checkout, fees, SLA and dispatch must read the same published version. |
| 4 | Bihar launch configuration and operational activation | **Blocked on owner-approved inputs.** Configure only the actual approved city/outlets and measured operational values; no inferred coordinates, fees, hours, radius or promise. |
| Later | Data-led optimization | Defer ML and automatic fee/SLA tuning until trustworthy stage metrics and an operational baseline exist; do not turn a target into a buyer guarantee. |

---

## References

- DoorDash: Per-market config architecture (Eng blog)
- Blinkit: City-level SLA config for 2,200+ stores
- Swiggy: Multi-city config for 500+ cities
- Uber: Dynamic config at hyperlocal scale
