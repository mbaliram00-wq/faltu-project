# Testing Strategy

**Last Updated:** 2026-08-16 (CI gate == verify; e2e/ws smoke now run in CI)
**Status: Partial**

> **Stage 1 (actual):** Unit tests across `packages/**` + `apps/**` (94 files, counts drift — see
> TEST_CATALOG.md, auto-synced by `scripts/sync-test-catalog.mjs`), monolith integration tests
> (2 files), `pnpm demo:e2e` lifecycle smoke + `pnpm ws:smoke` — both run in the CI integration job
> against a live monolith + ws-gateway. Everything below that
> mentions PACT, chaos, load testing, Detox, Percy, BrowserStack, Testcontainers, or k6 is **aspirational /**
> **Planned**. See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

---

## Testing Philosophy

Testing exists to give the team **confidence to deploy**, not to hit a coverage number.

| Principle | Meaning |
|-----------|---------|
| **Test the risk, not the code** | Focus on business logic, state machines, validation schemas, and API contracts. Generated code, boilerplate, and config files need minimal testing. |
| **Fast feedback** | Unit tests run in < 10ms each. If a test layer takes too long to run, developers will skip it. Speed is a feature. |
| **One assertion per concern** | Each test validates one behavior. "Order creation creates an order" and "Order creation deducts inventory" are separate tests — when one fails, you know exactly what broke. |
| **Tests are code** | Same review, same standards, same linting. No throwaway tests. |
| **Actual over aspirational** | This document lists planned test levels. The implementation status table below shows what actually runs in CI. New test layers are added when the codebase needs them, not when a template says so. |

---

## Release Criteria

A release is go/no-go gated on these checks. All must pass for production deploy:

| Gate | Source | Stage 1 | Stage 2+ Target |
|------|--------|---------|-----------------|
| `pnpm typecheck` | `tsc --noEmit` | ✅ Required | ✅ Required |
| `pnpm lint` | ESLint | ✅ Required | ✅ Required |
| `pnpm test` | Vitest (unit) | ✅ Required | ✅ Required |
| Integration tests | Vitest + Docker | ✅ Required | ✅ Required |
| Coverage gate | `vitest --coverage` (v8, whole-repo) | ✅ Enforced — floor lines 40% / stmts 38% / funcs 31% / branches 29% (`vitest.config.ts`) + per-app floors (see `check-app-coverage.mjs`), part of `pnpm verify` + CI gate; ratchet up, never down | Required (85/80/90% per file type) |
| SAST | SonarQube | ❌ Not configured | Required on PR |
| Contract (PACT) | PACT broker | ❌ Not configured | Required on API change |
| E2E (hot-path) | Detox | ❌ Not configured | Required on every PR |
| E2E (full) | Detox | ❌ Not configured | Required on release |
| DAST | OWASP ZAP | ❌ Not configured | Weekly |
| Load | k6 | ❌ Not configured | Weekly drill |
| Chaos | opossum + nock | ❌ Not configured | Weekly drill |
| Manual QA sign-off | TestRail / checklist | ✅ Required for first deploy | Required |

---

## Changelog

| Date | Change |
|------|--------|
| 2026-08-16 | Coverage gate enforced (v8, floor lines 30%, part of verify); JUnit artifacts + retry:1 for flakes. Ratchet policy below. |
| 2026-07-25 | Added Testing Philosophy, Release Criteria, Changelog sections. Marked aspirational targets clearly. Actual count corrected to 58 unit + 1 integration. |
| 2026-07-22 | Added integration test infra (Docker Compose, vitest config, setup script) |
| 2026-07-19 | Initial draft — full target pyramid, PACT contracts, chaos scenarios |

### Coverage ratchet policy

- Global floor lives in `vitest.config.ts` → `coverage.thresholds`; **per-app floors** live in `docs/scripts/check-app-coverage.mjs` (each app's line % — web UIs currently at floor 0 with a warning until they gain tests). Both are part of `pnpm verify` and the CI gate, so pre-push and CI enforce the same numbers.
- **Raise** at milestones (new module promoted, test-writing sprint): bump the lowest comfortably-exceeded threshold, commit the bump as its own `chore(test):` commit, update the table above.
- **Never lower** a threshold except to re-baseline after a deliberate scope reduction (dead-code sweep), and only with a ledger entry in `docs/audit/lessons-ledger.md` explaining why.
- Coverage is a floor, not a target — the philosophy above (test the risk, not the code) still governs what gets tested.

---

## Testing Pyramid

```
             ╱╲
            ╱  ╲
           ╱ E2E╲              < 10 tests (critical user journeys)
          ╱──────╲
         ╱        ╲
        ╱ Contract ╲           < 100 tests (per cross-service API contract)
       ╱   (PACT)   ╲
      ╱──────────────╲
     ╱                ╲
    ╱  Integration     ╲       < 500 tests (service-level, with Testcontainers)
   ╱                    ╲
  ╱──────────────────────╲
 ╱                        ╲
╱      Unit + Component     ╲    < 5,000 tests (pure logic, mocked deps)
╱────────────────────────────╲
```

| Layer            | Count         | Speed         | Runs On                | Purpose                                                  |
| ---------------- | ------------- | ------------- | ---------------------- | -------------------------------------------------------- |
| Unit + Component | 5,000+        | < 10ms each   | Every commit           | Pure logic, data transformations, validation schemas     |
| Integration      | 500+          | < 2s each     | Every PR               | Service boundaries, database queries, cache behavior     |
| Contract (PACT)  | 100+          | < 5s each     | Every PR on API change | Cross-service HTTP contract compatibility                |
| Chaos            | 20+ scenarios | < 30 min      | Weekly                 | Infrastructure resilience (network, node, DB failures)   |
| E2E              | 10+           | < 10 min each | Every release          | Critical user journeys (order → payment → delivery)      |
| Load             | 7 scenarios   | < 60 min      | Weekly 2 AM Drill      | Performance baselines, autoscaling, bottleneck discovery |

---

## Testing Conventions

### Naming & Structure

| Convention | Rule | Example |
|---|---|---|
| File suffix | `.test.ts` (not `.spec.ts`) | `order-service.test.ts` |
| Co-location | Test file next to source | `src/service.ts` → `src/service.test.ts` |
| Directory mirror | Integration tests mirror `src/` layout under `test/` | `test/integration/payment/payment-flow.test.ts` |
| Test ID | `[MODULE]-[SCENARIO]-[NNN]` in test name | `ORDER-TIMEOUT-001` |
| Describe nesting | Outer: module, Inner: scenario | `describe('OrderService')` → `describe('timeout')` |

### Parallelization

| Dimension | Strategy | Config |
|---|---|---|
| Unit tests | Shard by service directory | Vitest `--shard` flag in CI per runner |
| Integration tests | Shard by test file (Testcontainers instances) | Jest `--maxWorkers=4` per CI runner |
| PACT contracts | Run sequentially per provider | PACT `--pact-verifier` sequential mode |
| E2E tests | Parallel by journey (isolated data per journey) | Detox `--device-pool` / Playwright workers |

CI splits tests across N runners (N = 4 for Stage 1), each runner picks a shard via `vitest --shard=N/M`.

### Coverage Enforcement

```yaml
# CI gate: vitest --coverage
coverage:
  threshold:
    service.ts: 85  # business logic — fail build below 85%
    validators.ts: 90  # validation schemas — fail build below 90%
    repository.ts: 80  # data access — warn below 80%, fail below 70%
  report:
    format: ['text', 'lcov', 'html']
    output: 'coverage/'
  pr_comment: true  # post coverage delta as PR comment
```

Coverage gate runs on every PR. If the threshold is not met, the PR cannot merge.

### Migration Testing

Every database migration must have tests that verify:

| Scenario | What It Validates |
|---|---|
| Apply migration | Schema matches expected state, no data loss |
| Rollback migration | `prisma migrate down` restores previous schema without errors |
| Dual-write (expand-contract) | New and old code paths write correctly during migration window |
| Zero-downtime | `CREATE INDEX CONCURRENTLY` does not block reads during migration |
| Data preservation | Existing rows survive migration (e.g., new column has correct default) |

Migration tests run as a separate CI stage before app deployment.

## Unit + Component Tests

### Scope

- Pure business logic (price calculation, tax computation, discount application)
- Zod validation schemas (every endpoint's `validators.ts`)
- State machine transitions (every valid + invalid path)
- Utility functions (formatting, date math, geo-coordinate math)
- RTK Query cache tag logic (tag invalidation correctness)
- React component rendering (prop-driven, no side effects)

### Rules

1. No network calls — all external dependencies mocked
2. No Firestore — Firestore reads are integration tests only
3. No file system — test data created in-memory
4. Coverage target: 90%+ for `service.ts` and `validators.ts` files
5. Coverage target: 80%+ for `repository.ts` files
6. Snapshot tests for React components only — no snapshot tests for data structures

### Tooling

| Layer                 | Tool                                | Report                        |
| --------------------- | ----------------------------------- | ----------------------------- |
| Backend (Node.js)     | Vitest                              | `vitest run --coverage`       |
| Mobile (React Native) | Jest + React Native Testing Library | `pnpm eco test <app>`         |
| Shared packages       | Jest                                | `pnpm --filter @faltu/* test` |

### Example: Validator Test

```typescript
import { createOrderSchema } from '../validators';

describe('createOrderSchema', () => {
  it('accepts valid order payload', () => {
    const result = createOrderSchema.safeParse({
      storeId: 'store_123',
      items: [{ productId: 'prod_456', quantity: 2 }],
      addressId: 'addr_789',
      paymentMethod: 'razorpay_upi',
    });
    expect(result.success).toBe(true);
  });

  it('rejects negative quantity', () => {
    const result = createOrderSchema.safeParse({
      storeId: 'store_123',
      items: [{ productId: 'prod_456', quantity: -1 }],
      addressId: 'addr_789',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toContain('quantity');
  });
});
```

---

## Integration Tests

### Scope

- Repository layer with real PostgreSQL (via Testcontainers)
- Redis cache behavior with real Redis
- Kafka/Redpanda event production and consumption
- Firestore read/write patterns (isolated Firebase emulator)
- API endpoint → service → repository → database round-trip

### Coverage (measured 2026-08-17)

The integration suites hit the monolith over HTTP (`:3000`), so the server is a
child process — vitest's in-process v8 coverage cannot see it. The server is
started with `NODE_V8_COVERAGE` (locally by `scripts/setup-integration.ts` when
:3000 is unreachable, in CI on the Start-server step) and raw V8 files are
merged with `c8` by `scripts/integration-coverage.mjs`:

```bash
NODE_V8_COVERAGE=coverage/integration-v8 pnpm test:integration
node scripts/integration-coverage.mjs   # → coverage/integration/ + monolith %
```

Measured (2026-08-17): monolith **45.6% lines / 45.6% stmts / 58.6% funcs /
60.8% branches** (2921 executable lines incl. server.ts). Report-only so far —
ratchet a floor in CI after 1–2 stable green runs.

### Infrastructure Setup (Current Implementation)

Integration tests use a separate Vitest config (`vitest.integration.ts`) with longer timeouts
and Docker Compose services:

```typescript
// vitest.integration.ts
export default defineConfig({
  test: {
    name: 'integration',
    include: ['apps/**/*.integration.test.ts', 'packages/**/*.integration.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    globalSetup: ['./scripts/setup-integration.ts'],
  },
})
```

The global setup script (`scripts/setup-integration.ts`) requires separately provisioned
PostgreSQL and dedicated, empty Redis. It creates a fresh guarded test database, pushes the
schema and seeds synthetic fixtures, starts its own monolith, and tears down only resources
it owns.

In CI (`.github/workflows/ci.yml`), the `integration` job:
1. Spins up Postgres 17 and Redis 7 as GitHub Actions services
2. Runs `prisma migrate deploy` and `prisma db seed`
3. Starts the monolith with a health-check wait loop (up to 30s)
4. Executes `vitest run --config vitest.integration.ts`

To run locally, provision disposable PostgreSQL and a fresh, exclusive Redis instance first.
Configure `TEST_DATABASE_URL` with a new test database name containing `test`, distinct from
`DATABASE_URL`; never use a development or production database. Configure `TEST_REDIS_URL`
as `redis://127.0.0.1:<dedicated-port>/0`, using a non-default port distinct from all working
Redis endpoints. The instance must be empty across all databases. Choose a free
`INTEGRATION_PORT` (default 3199). Keep credentials in local environment configuration, not
in committed files or logs.

```bash
pnpm test:integration
```

Do not pre-create the test database, manually migrate or seed the working database, reuse a
development monolith, or flush shared Redis. The suite fails closed on invalid configuration
or an existing test database. See `scripts/test-db-guard.ts` and `scripts/test-redis-guard.ts`
for the executable checks.

> **Planned:** Migrate to Testcontainers for per-suite container lifecycle when integration test
> volume exceeds 50 tests. The Docker Compose approach is simpler for the current 3-test suite.

### Test Data Factory Pattern

```typescript
// @faltu/testing-utils/factories.ts
export function createTestOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: `ord_test_${nanoid()}`,
    storeId: 'store_test_001',
    userId: 'usr_test_001',
    items: [{ productId: 'prod_test_001', quantity: 2, price: 99 }],
    totalAmount: 198,
    status: OrderStatus.PAYMENT_CONFIRMED,
    createdAt: new Date(),
    ...overrides,
  };
}
```

### Integration Test Example

```typescript
describe('Order Repository', () => {
  let infra: TestInfrastructure;

  beforeAll(async () => {
    infra = await startTestInfrastructure();
    process.env.DATABASE_URL = infra.pgUrl;
    process.env.REDIS_URL = infra.redisUrl;
  });

  afterAll(async () => {
    await infra.stop();
  });

  it('creates order and updates inventory atomically', async () => {
    const order = await orderRepository.createOrder({
      storeId: 'store_001',
      items: [{ productId: 'prod_001', quantity: 1 }],
      userId: 'user_001',
    });

    const inventory = await inventoryRepository.getStock('store_001', 'prod_001');
    expect(inventory.quantity).toBe(99); // started at 100
    expect(order.status).toBe('PAYMENT_CONFIRMED');
  });
});
```

---

## Contract Tests (PACT)

### Why PACT

Every cross-service HTTP call has a provider (the service that owns the data) and a consumer (the service that calls
it). Without contract tests, a provider can change its response schema and break every consumer silently. PACT catches
this at PR time, not at 2 AM.

### Contract Flow

```
Consumer (Order Service)                     Provider (Inventory Service)
        │                                             │
        ├── Writes PACT file ─────────────────────────┤
        │   "I expect: { productId, quantity }        │
        │    → { success: true, newStock: 99 }"        │
        │                                             │
        │                                  Provider verifies:
        │                                   "Can I still satisfy
        │                                    all consumer contracts?"
        │                                             │
        │   PACT upload to broker ───────────────────►│
        │                                             │
        │◄── Verification result ─────────────────────┤
        │    ✅ 3 contracts match                       │
        │    ❌ 1 contract broken:                      │
        │       GET /inventory/{id}                     │
        │       expected { batchNumber }                │
        │       got missing field                       │
```

### PACT Broker

- Hosted at `pact.faltu.internal`
- Every service publishes its consumer contracts on CI
- Every service verifies all consumer contracts before merge
- Broken contract blocks the PR

### Contract Registry

> Full PACT contract registry is maintained in API.md (39 contracts). This section is a summary; refer to API.md for the
> complete list.

| Consumer          | Provider            | Endpoints                                            | Contract File             |
| ----------------- | ------------------- | ---------------------------------------------------- | ------------------------- |
| Order Service     | Inventory Service   | `POST /v1/inventory/pick`, `GET /v1/inventory/stock` | `order-inventory.json`    |
| Order Service     | Payment Service     | `GET /v1/payments/status`                            | `order-payment.json`      |
| Dispatch Engine   | Logistics Service   | `GET /v1/logistics/eta`                              | `dispatch-logistics.json` |
| Dispatch Engine   | Delivery Matching   | `GET /v1/matching/score`                             | `dispatch-matching.json`  |
| Picker Service    | Inventory Service   | `POST /v1/inventory/pick`                            | `picker-inventory.json`   |
| Picker Service    | Catalog Service     | `GET /v1/catalog/products`                           | `picker-catalog.json`     |
| Notification      | Order Service       | `GET /v1/orders/{id}`                                | `notification-order.json` |
| Payment Service   | Razorpay (external) | `POST /v1/payments/webhook`                          | `payment-razorpay.json`   |
| Support Service   | Order Service       | `GET /v1/orders/{id}`                                | `support-order.json`      |
| Analytics Service | Order Service       | `GET /v1/orders/stats`                               | `analytics-order.json`    |
| Manager App       | Analytics Service   | `GET /v1/analytics/dashboard`                        | `manager-analytics.json`  |

### PACT Test Example

```typescript
// Consumer side (Order Service tests)
import { Pact } from '@pact-foundation/pact';

const provider = new Pact({
  consumer: 'OrderService',
  provider: 'InventoryService',
});

describe('Order Service → Inventory Service contract', () => {
  beforeAll(() => provider.setup());
  afterAll(() => provider.finalize());

  it('consumes a valid inventory pick response', async () => {
    await provider.addInteraction({
      state: 'product has sufficient stock',
      uponReceiving: 'a request to pick inventory',
      withRequest: {
        method: 'POST',
        path: '/v1/inventory/pick',
        body: { productId: 'prod_001', quantity: 1, storeId: 'store_001' },
      },
      willRespondWith: {
        status: 200,
        body: {
          success: true,
          newStock: 99,
          productId: 'prod_001',
          batchNumber: 'BATCH-2026-07',
        },
      },
    });

    const result = await orderClient.pickInventory('store_001', 'prod_001', 1);
    expect(result.success).toBe(true);
    expect(result.newStock).toBe(99);
  });
});
```

---

## Browser & Mobile Performance Testing

| Target | Tool | Budget | CI Gate |
|---|---|---|---|
| Web LCP (Largest Contentful Paint) | Lighthouse CI | < 2.5s | PR blocking |
| Web CLS (Cumulative Layout Shift) | Lighthouse CI | < 0.1 | PR blocking |
| Web TBT (Total Blocking Time) | Lighthouse CI | < 200ms | PR blocking |
| Mobile cold start | Detox + custom metric | < 2.0s | Release blocking |
| Mobile screen transition | Detox + `performance` API | < 300ms | Release blocking |
| Mobile image load (4G) | Detox network throttle | < 1.0s | Release blocking |

Lighthouse CI runs on every PR with a 72-hour snapshot baseline against staging. Mobile performance metrics are captured during E2E runs via Detox's `device.getPerformance()`.

---

## Chaos Engineering

### Principles

1. **Start small** — begin with dependency failure injection (opossum circuit breaker + nock mock layer), not full node destruction
2. **Steady state hypothesis** — before each experiment, define what "normal" looks like (p95 latency < 200ms, error
   rate < 0.5%)
3. **Run during drills** — chaos experiments are part of the 2 AM Drill, never triggered ad-hoc
4. **Blast radius limited** — experiments affect only one service or one pod at a time
5. **Auto-rollback** — if the experiment causes a P0/P1 incident, stop immediately and restore

### Chaos Scenarios

| Scenario                    | Tool                                     | Frequency | Expected Behavior                                                        | Fail Condition                   |
| --------------------------- | ---------------------------------------- | --------- | ------------------------------------------------------------------------ | -------------------------------- |
| Payment service goes down   | opossum circuit breaker + nock (HTTP 503) | Weekly    | Orders queue in PENDING_PAYMENT, retry with backoff, alert after 30s     | Orders lost, double charges      |
| Redis node failure          | Redis sentinel failover                  | Bi-weekly | Inventory reads fall back to PostgreSQL, writes queue to Redis replicas  | Phantom stock, overselling       |
| PostgreSQL primary failure  | `pg_ctl promote` on replica              | Monthly   | Read replicas serve reads, writes queue to WAL, auto-failover within 30s | Data loss > 5s, failed writes    |
| Kafka broker failure        | Stop 1 of 3 Redpanda nodes               | Monthly   | Partition leaders rebalance, producers retry, consumers rebalance        | Message loss, consumer lag > 60s |
| Network partition (service) | nock delay + opossum timeout (500ms+ on all calls) | Weekly    | Circuit breakers open, degraded responses served, alerts fire within 30s | Cascading failure                |
| DNS failure                 | Block outbound DNS                       | Monthly   | Cached resolutions serve, new deployments fail                           | Deployment failure               |
| Certificate expiry          | Clock skew + expired cert                | Quarterly | TLS handshake fails, health check alerts, auto-renewal retry             | Full outage                      |
| ScyllaDB node failure       | Stop 1 of 3 ScyllaDB nodes               | Monthly   | Reads route to remaining nodes, writes queue hints                       | Data unavailability > 30s        |
| Typesense node failure      | Stop 1 of 2 Typesense nodes              | Monthly   | Search falls back to PostgreSQL LIKE query                               | Search degradation > 500ms       |
| Firebase Auth throttling    | Rate limit test Firebase Auth            | Monthly   | JWT validation caching kicks in, degraded auth accepted                  | All orders fail                  |

### Implementation Plan

| Step | Action | Tool | When |
|---|---|---|---|
| 1 | Implement `@faltu/resilience` circuit breaker package with opossum | opossum, nock | Week 1 of Stage 1 |
| 2 | Wire circuit breaker to payment PSP call in Order Service | opossum | Week 2 |
| 3 | Deploy first chaos scenario (Payment Service down) in staging | nock HTTP 503 interceptor | Week 3 |
| 4 | Add chaos step to 2 AM Drill — automated, non-blocking | CI pipeline | Week 4 |
| 5 | Expand to Redis, PostgreSQL, Redpanda scenarios | Per-service fault injection | Stage 1 ongoing |
| 6 | Production chaos experiments in low-traffic window | Feature-flagged fault injection | Stage 2 |

### Production Verification Tests

After every deployment, a lightweight smoke test runs against the production environment to validate the deploy didn't break the critical path:

| Test | Endpoint | Expected | Frequency |
|---|---|---|---|
| Health check | `GET /healthz` | 200 OK | Every deploy |
| Store list | `GET /v1/stores?lat=X&lng=Y` | Returns store list | Every deploy |
| Product search | `GET /v1/catalog?q=milk` | Returns results | Every deploy |
| Place order | `POST /v1/orders` (with test card) | Returns 201 with order | Every deploy |
| Order status | `GET /v1/orders/:id` | Returns valid order | Every deploy |

These use a dedicated test buyer account with a non-reusable test payment method. Failures block the deploy pipeline and page on-call.

### Experiment Template

```yaml
experiment:
  name: payment-service-down
  hypothesis:
    'When Payment Service returns 503, Order Service queues orders in PENDING_PAYMENT and retries with backoff. No
    orders are lost.'
  steady_state:
    error_rate: '< 0.5%'
    p95_latency: '< 200ms'
    order_throughput: '> 10/sec'
  fault_injection:
    target: payment-service
    method: http-503
    duration: 5m
    coverage: 50% of traffic
  observability:
    - metric: order_payment_pending_count
      expect: 'increases during fault, decreases when fault stops'
    - metric: order_failure_rate
      expect: 'stays < 2% during fault'
    - metric: payment_retry_count
      expect: 'increases during fault'
  rollback:
    trigger: 'order_failure_rate > 5% OR Buyer complaints > 10 in 1 min'
    action: 'Revert fault injection, alert on-call'
```

---

## E2E Tests

### Scope

10 critical user journeys that cover the entire order lifecycle:

1. **Browse → Add to cart → Checkout → Payment → Order created**
2. **Order accepted by store → Picker assigned → Items picked → Packed**
3. **Rider assigned → Rider arrives at store → Items handed off → Delivered**
4. **Item out of stock → Substitute suggested → Customer approves → Delivered**
5. **Order delayed → Proactive notification → Customer receives coupon**
6. **Payment fails → Retry with different method → Success**
7. **Customer support ticket → Voice AI resolves → Ticket closed**
8. **Fraud detection flags order → Admin reviews → Order cancelled**
9. **Manager views dashboard → Identifies SLA breach → Takes action**
10. **Partner updates menu → New item appears in catalog → Customer orders it**

### Tool

| Component         | Tool                                   | Purpose                |
| ----------------- | -------------------------------------- | ---------------------- |
| API tests         | `pnpm eco e2e`                         | Backend service chains |
| Mobile E2E        | Detox (iOS) + Maestro (cross-platform) | Full app flows         |
| Visual regression | Percy / Chromatic                      | UI snapshot comparison |

### Mobile E2E Guidance

| Concern | Approach |
|---|---|
| Device farm | BrowserStack / Sauce Labs for cross-device coverage (top 5 devices by market share) |
| iOS vs Android split | 50/50 coverage for critical journeys, Android priority for budget runs |
| Parallel execution | Detox `--device-pool` with 4 devices in parallel, Maestro cloud workers |
| Screenshot baselines | Percy per-screen diff with 0.1% pixel threshold, auto-accept on PR merge |
| Gesture testing | Pinch-zoom, swipe-to-refresh, long-press for multi-select scenarios |

### Visual Regression Strategy

| Level | Scope | Tool | Threshold | Review |
|---|---|---|---|---|
| Component | Individual UI components | Chromatic | 0% pixel diff (exact match) | Auto-accept on PR merge |
| Screen | Full-page screenshots | Percy | 0.1% pixel diff | Manual review in PR |
| Flow | Multi-step journey screenshots | Detox + Percy | 0.5% pixel diff | Manual review on release |

Baselines are captured on every PR. Diff review is part of the code review process.

### E2E Data Isolation

Each E2E test journey seeds its own data via API before running:

| Data | Seed Method | Cleanup |
|---|---|---|
| Test store | `POST /v1/admin/stores` with `x-e2e-seed: true` | TTL-based cleanup (24h) or explicit DELETE |
| Test products | `POST /v1/admin/products` with store ID | Same TTL |
| Test buyer | Firebase Auth test user creation | Delete via admin API after suite |
| Test rider | Create rider via Dispatch admin API | Delete after suite |
| Payment token | Razorpay test mode card token | No cleanup needed (sandbox) |

Parallel E2E journeys use unique prefixes (`e2e-{journey-name}-{run-id}`) to avoid collisions. The CI runner ID is appended to all seeded resource names.

### E2E Test Command

```bash
# Run all E2E tests
pnpm eco e2e

# Run with services auto-start
pnpm eco e2e --auto

# Run specific journey
pnpm eco e2e --journey order-to-delivery

# Run with test data reset
pnpm eco e2e --reset

# Run on PR for hot-path journeys (1, 2, 3, 6)
pnpm eco e2e --pr

# Run with retry on flake (max 2 retries)
pnpm eco e2e --retry 2
```

---

## Test Data Management

### Data Sources

| Environment | Source                         | PII               | Reset Frequency |
| ----------- | ------------------------------ | ----------------- | --------------- |
| Development | Generated (factories)          | No                | Per test run    |
| CI          | Generated (factories)          | No                | Per CI run      |
| Staging     | Anonymized production snapshot | No (PII scrubbed) | Weekly          |
| Load test   | Synthetic generator            | No                | Per drill       |
| Production  | Real data                      | Yes               | N/A             |

### Anonymization Rules

Before any production data reaches non-production environments:

- Phone numbers: replaced with `+91 9XXXXXXX01` (sequential, unique)
- Email addresses: replaced with `user-{id}@faltu.test`
- Addresses: street-level granularity preserved, house numbers randomized
- Names: replaced with random name from test dataset
- Device IDs: replaced with UUIDs
- Payment tokens: excised entirely

### Database Reset

```bash
# Reset all test databases
pnpm eco db:reset
# Resets PostgreSQL (truncate all tables + re-seed)
# Flushes Redis (FLUSHALL)
# Resets Firestore emulator (delete all documents)
# Resets Redpanda (delete and recreate topics)
```

---

## CI/CD Test Gates

| Gate             | When                     | Command                     | Blocking     | Timeout |
| ---------------- | ------------------------ | --------------------------- | ------------ | ------- |
| Unit + Component | Every commit             | `pnpm eco test:unit`        | Yes          | 5 min   |
| Type check       | Every commit             | `pnpm eco typecheck`        | Yes          | 3 min   |
| Lint             | Every commit             | `pnpm eco lint`             | Yes          | 2 min   |
| SAST + SonarQube | Every PR                 | `sonar-scanner`             | Yes          | 10 min  |
| Coverage gate    | Every PR                 | `vitest --coverage`         | Yes          | 5 min   |
| Integration      | Every PR                 | `pnpm eco test:integration` | Yes          | 15 min  |
| Migration test   | Every PR with migration  | `pnpm eco test:migrations`  | Yes          | 10 min  |
| Contract (PACT)  | Every PR on API change   | `pnpm eco test:pact`        | Yes          | 10 min  |
| E2E (hot-path)   | Every PR (journeys 1,2,3,6) | `pnpm eco e2e --pr`        | Yes          | 15 min  |
| E2E (full)       | Every release            | `pnpm eco e2e`              | Yes          | 30 min  |
| Load (smoke)     | Every PR (hot path only) | `pnpm eco drill:smoke`      | Yes (blocking) | 5 min   |
| Load (full)      | Weekly (2 AM Drill)      | `pnpm eco drill:full`       | Warning only | 60 min  |
| Chaos            | Weekly                   | `pnpm eco drill:chaos`      | Info only    | 30 min  |
| DAST             | Weekly                   | `zap-cli quick-scan`        | No           | 30 min  |

Performance regression enforcement (consistent with LOAD_TESTING.md): `pnpm eco drill:smoke` runs on every hot-path PR and blocks if p95 > 1.5× baseline or error rate > 0.5%. Load-smoke is warning-only for non-hot-path PRs.

---

## Flaky Test Management

### Detection

Every CI run tracks pass-on-first-attempt vs pass-on-retry per test:

| Metric | Source | Alert Threshold |
|---|---|---|
| Flake rate (24h) | CI pipeline metadata | > 1% → Slack #test-health |
| Flake rate (7d rolling) | CI pipeline metadata | > 0.5% → Slack #test-health |
| Top-10 flakiest tests | CI dashboard | Weekly review |

### Auto-Quarantine

A test that fails ≥ 3 times in the last 10 CI runs on the same commit is auto-quarantined:

1. Moved to `test/quarantine/` directory
2. Removed from blocking CI gates
3. Creates a Jira ticket with `[QUARANTINE]` prefix, auto-assigned to last committer of the test file
4. Quarantined tests are run in a non-blocking "quarantine" CI stage
5. A test leaves quarantine when it passes 10 consecutive runs

### Retry Policy

| Test Type | Max Retries | Retry on | Pass-on-retry counts as flake? |
|---|---|---|---|
| Unit | 0 | — | N/A |
| Integration | 1 | Infrastructure timeout | Yes (flagged in report) |
| PACT | 1 | Provider not ready | Yes |
| E2E | 2 | Any failure | Yes (investigated if > 1 retry needed) |
| Load | 1 | Resource contention during setup | No (rerun entire scenario) |

### Triage Workflow

```
Flake detected (pass-on-retry or quarantine trigger)
    │
    ├── Flake rate < 1% → tracked in dashboard, no immediate action
    │
    ├── Flake rate > 1% → Slack #test-health alert
    │       └── On-call engineer triages within 1 business day
    │
    └── Auto-quarantined test → Jira ticket created
            └── Owning team resolves within 1 sprint or test stays quarantined
```

## Test Reporting & Visibility

| Artifact | Tool | Retention | Where |
|---|---|---|---|
| Test results (JUnit XML) | CI pipeline | 90 days | CI artifact store |
| Coverage report (HTML) | `vitest --coverage` | 90 days | CI artifact store + PR comment |
| Flake dashboard | CI metadata + BigQuery | Rolling 90 days | Grafana (test health panel) |
| Suite duration trend | CI metadata | Rolling 90 days | Grafana |
| Failure screenshots (E2E) | Detox/Playwright | 30 days | CI artifact store |
| PACT contract verification | PACT broker UI | Indefinite | `pact.faltu.internal` |

## PACT Broker Setup

| Config | Value |
|---|---|
| Host | `pact.faltu.internal` |
| CI integration | `pact-js` publisher in CI after test: `pact-broker publish ./pacts --broker-base-url https://pact.faltu.internal` |
| Version strategy | Contract version = Git commit SHA. Tagged with `branch`, `stage` (dev/staging/prod) |
| Webhook | On contract change, trigger consumer CI to re-verify. On verification failure, block provider deploy |
| Can-i-deploy | `pact-broker can-i-deploy --pacticipant OrderService --version $(git rev-parse HEAD)` — gated in CI |

## Quality Metrics & Targets

| Metric                               | Target                               | Measurement            |
| ------------------------------------ | ------------------------------------ | ---------------------- |
| Unit test coverage                   | > 85%                                | `jest --coverage`      |
| Integration test coverage            | > 70% of services covered            | Custom script          |
| Contract test coverage               | 100% of cross-service HTTP contracts | PACT broker            |
| E2E journey coverage                 | 10 critical journeys all green       | Detox/Maestro          |
| Flaky test rate                      | < 1% (no more than 1 in 100 runs)    | CI flaky test detector |
| Test suite time (unit + integration) | < 15 min total                       | CI pipeline            |
| Load test pass rate                  | 100% (all 7 scenarios green)         | 2 AM Drill report      |
| Chaos experiment pass rate           | > 80% (steady state maintained)      | Monthly review         |

---

## Testing Anti-Patterns (Forbidden)

1. **❌ Hand-rolled mocks** — use `@faltu/testing-utils` factories only. Hand-rolled mocks diverge from production.
2. **❌ `@/` aliases in tests** — use relative paths. Webpack aliases resolve differently in test vs production.
3. **❌ Shared mutable test state** — every test gets fresh data. No `beforeAll` that sets state for multiple tests.
4. **❌ Network-dependent tests** — no test should require internet access (API mocking for external services).
5. **❌ Time-dependent assertions without freeze** — always use `jest.useFakeTimers()` for time-sensitive logic.
6. **❌ Testing framework internals** — don't test that React renders a component; test what the user sees/does.
7. **❌ Sneaky coverage ignores** — `/* istanbul ignore */` requires code review approval.
8. **❌ Production data in tests** — no real phone numbers, addresses, or payment tokens in test fixtures.
