# Multi-City Configuration Architecture

**Last Updated:** 2026-07-24
**Status: Implemented** — Redis overlay per city (`faltu:city:{slug}`) merged over code defaults; admin `PATCH /config/cities/:slug` hot-updates delivery fee / free-delivery threshold / SLA / hours / radius, effective immediately. Fleet mix, surge thresholds, tax rates remain per-service reads of the same overlay; JSON-file hierarchy below superseded by Redis overlay + code defaults.

> Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Externalized per-city configuration enabling rapid expansion without code changes. Every city parameter is hot-reloadable, Redis-backed, and versioned.

---

## Design Principle

> **Every city-level decision lives in config, not code.**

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

## Configuration Schema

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

## Storage & Hot-Reload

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

## Config Admin (admin-app)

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

## Versioning & Rollback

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

## City Lifecycle

```
ONBOARDING → ACTIVE → SUSPENDED → DECOMMISSIONED
```

| Phase | Config State | Operations |
|-------|-------------|------------|
| ONBOARDING | City config created but delivery disabled | Store setup, rider onboarding, test orders |
| ACTIVE | Full config live, delivery enabled | Normal operations |
| SUSPENDED | Delivery disabled, config preserved | Temporary pause (regulatory, operational) |
| DECOMMISSIONED | Config archived, stores closed | City exit |

---

## Build Order

| Phase | Component | Notes |
|-------|-----------|-------|
| MVP | City config in hardcoded JSON | Single city (Gurgaon) — no dynamic config yet |
| Phase 1 | First-class config structs in code | Define all TypeScript interfaces; still file-based |
| Phase 2 | Redis-backed config with hot-reload | Admin-app config editor, OrderEvent audit trail |
| Phase 2 | Multi-city config propagation | 2nd city → config template → override per city |
| Phase 3 | Config promotion workflow | Draft → review → staged deploy |
| Phase 4 | ML-driven config optimization | Auto-tune surge pricing, delivery fees |

---

## References

- DoorDash: Per-market config architecture (Eng blog)
- Blinkit: City-level SLA config for 2,200+ stores
- Swiggy: Multi-city config for 500+ cities
- Uber: Dynamic config at hyperlocal scale
