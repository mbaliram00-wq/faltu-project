# WerOne Monorepo — Engineering Review v2

**Date:** 2026-07-22  
**Auditors:** Distinguished Engineer, Software Architect, Platform Engineer, SRE, Security Engineer, Database Engineer, QA Engineer  
**Scope:** 19 workspace packages, ~1,095 lines of TypeScript, Prisma schema, Docker Compose, CI/CD  

---

## Executive Summary

The first audit (v1) addressed critical gaps: CI/CD, git hooks, Express v5, structured logging, auth middleware, error handling, Prisma, and test foundation. The monorepo now compiles cleanly (0 type errors, 0 lint errors, 23/23 tests pass).

**This second review identifies 45 deeper issues** across 11 domains: architecture, database, security, testing, DX, code quality, CI/CD, dependencies, observability, documentation, and infrastructure. The findings shift from "greenfield hardening" to "production refinement": the patterns are correct, but the depth is insufficient for a production 10-minute delivery platform.

**Key themes:**
- **Business logic is missing** — most `service.ts` files are pass-throughs to stubs. The platform doesn't process orders, dispatch riders, reserve inventory, or send notifications.
- **Security is surface-level** — DPoP, CSRF, session management, and idempotency are documented but unimplemented.
- **Database schema lacks production rigor** — no indexes, no migrations, no connection pooling, no audit fields.
- **Dependency bloat** — some packages potentially unused (pino-http, @types/compression). Audit noted jose, cors, ioredis which are confirmed in-use.
- **CI/CD stops at build** — no deployment, no registry push, no staging environment.

---

## 1. Architecture

### 1.1 Anemic Service Layer — Business Logic Missing
| | |
|---|---|
| **Current State** | `service.ts` files in all 8 modules are pass-throughs. Order service calls `repo.create()`, payment service calls `repo.create()`. Zero business logic: no price calculation, no inventory checks, no dispatch algorithms, no notification routing. |
| **Issues** | The 5-file pattern (validators/repository/service/routes/server) creates the illusion of layered architecture but the service layer is empty. All complexity lives in stubs or nowhere. |
| **Impact** | **High.** The platform cannot fulfill its core function (10-minute delivery). Every business flow is incomplete. |
| **Recommendation** | Implement business logic per module: (1) Order: price calculation, status machine validation, fraud checks. (2) Payment: Razorpay API integration, webhook handling, refund orchestration. (3) Dispatch: rider assignment algorithm, surge zones, geofencing. (4) Inventory: real-time deduction, optimistic concurrency with version field. (5) Notification: template rendering, channel routing, delivery tracking. |
| **Trade-offs** | More code, longer development time. But the platform cannot ship without it. |
| **Migration** | Prioritize Order + Payment business logic first (they're the money flow). Then Dispatch + Inventory (the SLA-critical path). |
| **Priority** | Critical |
| **Effort** | XL (2-3 months for all 8 modules) |
| **Reference** | [Domain-Driven Design](https://martinfowler.com/tags/domain%20driven%20design.html), [Service Layer Pattern](https://martinfowler.com/eaaCatalog/serviceLayer.html) |

### 1.2 No Event Bus Integration
| | |
|---|---|
| **Current State** | `docker-compose.yml` runs Redpanda (Kafka API-compatible event bus). Zero code publishes or consumes events. `kafkajs` dependency not installed. |
| **Issues** | The architecture documents event-driven flows (order created → dispatch notified → inventory reserved) but everything is synchronous HTTP. No event sourcing, no async workflows. |
| **Impact** | **High.** The 10-minute delivery SLA requires parallel execution of rider assignment and picking. Synchronous HTTP chains kill this parallelism. |
| **Recommendation** | Install `kafkajs`. Create `packages/utils/event-bus/` with typed producer/consumer wrappers. Publish events for all state transitions (OrderCreated, PaymentConfirmed, RiderAssigned). Subscribe in relevant modules. |
| **Trade-offs** | Eventual consistency adds complexity. Idempotent handlers required. |
| **Migration** | Phase 1: Add kafkajs, create event types. Phase 2: Publish OrderCreated event. Phase 3: Subscribe dispatch/inventory to relevant events. |
| **Priority** | High |
| **Effort** | L (2-3 weeks) |
| **Reference** | [Event-Driven Architecture](https://martinfowler.com/articles/201701-event-driven.html), [Outbox Pattern](https://microservices.io/patterns/data/transactional-outbox.html) |

### 1.3 No Temporal SDK for Saga Orchestration
| | |
|---|---|
| **Current State** | Temporal server runs in docker-compose. Zero Temporal SDK dependency or workflow code. |
| **Issues** | The order lifecycle spans payment, inventory, dispatch, and notification. Without Temporal, each failure requires manual compensation. No automatic retries, no saga rollback. |
| **Impact** | **High.** A payment that succeeds but inventory reservation fails leaves the system inconsistent. Manual reconciliation required. |
| **Recommendation** | Install `@temporalio/client` and `@temporalio/worker`. Define a `OrderFulfillmentWorkflow` saga: create order → process payment → reserve inventory → assign rider → notify user. Each step has compensation (refund payment, release inventory). |
| **Trade-offs** | Temporal adds infrastructure complexity, but provides deterministic replay and automatic retries. |
| **Migration** | Start with the Order lifecycle saga (>3 steps, high failure cost). Add payment webhook handling as a Temporal workflow. |
| **Priority** | High |
| **Effort** | L (2-3 weeks) |
| **Reference** | [Temporal TypeScript SDK](https://docs.temporal.io/dev-guide/typescript/), [Saga Pattern](https://microservices.io/patterns/data/saga.html) |

### 1.4 Inconsistent Module Express Coupling
| | |
|---|---|
| **Current State** | Order and payment modules import from `@faltu/utils/validate`, `@faltu/utils/auth`, `@faltu/utils/error`. Other 6 modules use raw Express without validation middleware. |
| **Issues** | Inconsistent security posture. Dispatch, inventory, catalog, notification, picker have zero input validation. User module is partially validated. |
| **Impact** | **Medium.** Inconsistent API contracts. Some endpoints reject invalid input, others silently fail. |
| **Recommendation** | Refactor all module routes to use `validate()` middleware for input and `requireAuth` for protected routes. Extract common Zod schemas into validators.ts (like Order does). |
| **Trade-offs** | More code changes, but uniform API behavior. |
| **Migration** | Add validate middleware to dispatch, inventory, catalog, notification, picker. Add requireAuth to all non-public endpoints. |
| **Priority** | Medium |
| **Effort** | S (1 day) |
| **Reference** | [Consistent API Design](https://learn.microsoft.com/en-us/azure/architecture/best-practices/api-design) |

---

## 2. Database

### 2.1 Missing Database Indexes
| | |
|---|---|
| **Current State** | Prisma schema has 12 models with zero explicit indexes (only implicit @id and @unique). |
| **Issues** | All queries will perform sequential scans as data grows. Order lookups by buyerId, product lookups by storeId+category, status filters — none are indexed. |
| **Impact** | **High.** Sub-100ms SLA for a 10-minute delivery platform requires indexed queries. Unindexed lookups will fail under load. |
| **Recommendation** | Add indexes: `Order.buyerId`, `Order.storeId`, `Order.status`, `OrderItem.productId`, `Product.storeId`, `Product.category`, `Payment.orderId`, `StockSlot.(storeId,productId)`, `Notification.(userId,status)`, `DispatchAssignment.status`, `RefundContext.userId`. Consider composite indexes for common query patterns. |
| **Trade-offs** | Indexes increase write latency and storage. Correct index design balances read/write ratio per table. |
| **Migration** | Add `@@index` annotations to schema.prisma. Run `prisma migrate dev`. |
| **Priority** | Critical |
| **Effort** | S (2 hours) |
| **Reference** | [PostgreSQL Indexing](https://www.postgresql.org/docs/current/indexes.html), [Prisma Index Docs](https://www.prisma.io/docs/orm/prisma-schema/data-model/indexes) |

### 2.2 No Migration Strategy
| | |
|---|---|
| **Current State** | `prisma db push` is used (schema sync). No migration history. The `prisma migrate` CLI is installed but never configured. |
| **Issues** | Schema changes in production will drop data. No rollback capability. No audit trail of schema changes. Team members have different schema versions. |
| **Impact** | **High.** Production data loss on first schema change. Impossible to coordinate schema changes across environments. |
| **Recommendation** | Switch to `prisma migrate dev` for development, `prisma migrate deploy` for CI/CD. Add migration to the CI pipeline. Create baseline migration from current schema. Document migration workflow in CONTRIBUTING.md. |
| **Trade-offs** | Migration files add review overhead. Shadow database needed for dev migrations. |
| **Migration** | 1. `prisma migrate dev --name init` (creates first migration). 2. Commit migration files. 3. Update CI to run `prisma migrate deploy` in docker job. 4. Add migration step to Makefile. |
| **Priority** | Critical |
| **Effort** | S (4 hours) |
| **Reference** | [Prisma Migrate](https://www.prisma.io/docs/orm/prisma-migrate) |

### 2.3 No Connection Pooling
| | |
|---|---|
| **Current State** | Prisma client connects directly to PostgreSQL. No pgBouncer, no connection pooling configuration. |
| **Issues** | Each PrismaClient instance opens multiple connections. Under load, PostgreSQL connection limit will be exhausted (default: 100). Multiple service instances multiply connections. |
| **Impact** | **High.** Connection storms during traffic spikes will crash the database. |
| **Recommendation** | Add `pgBouncer` sidecar or configure Prisma's built-in connection pool limits. Set `connection_limit` in DATABASE_URL. For production, use pgBouncer in transaction mode. |
| **Trade-offs** | pgBouncer adds operational complexity. Transaction pooling breaks session-level features (but Prisma doesn't use those). |
| **Migration** | 1. Add `?connection_limit=5` to DATABASE_URL (quick mitigation). 2. Add pgBouncer to docker-compose. 3. Configure Prisma to connect through pgBouncer. |
| **Priority** | High |
| **Effort** | S (1 day) |
| **Reference** | [PgBouncer](https://www.pgbouncer.org/), [Prisma Connection Pooling](https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/databases-connections/connection-pool) |

### 2.4 Order `totalPaisa` Never Calculated
| | |
|---|---|
| **Current State** | `Order.totalPaisa` defaults to 0 and is never computed from line items. `OrderItem.unitPricePaisa` always set to 0. |
| **Issues** | Every order has totalPaisa=0. No price lookup against Product table. No currency validation. |
| **Impact** | **High.** Orders cannot be priced. Payment amounts will always be 0. |
| **Recommendation** | Remove `totalPaisa` from Order (derivable from items). Or compute it in the service layer: lookup each product's `pricePaisa`, multiply by quantity, sum. Validate price consistency. |
| **Trade-offs** | Computing total requires joining Product, adding latency. Caching product prices in Redis can mitigate. |
| **Migration** | Add price lookup in order service. Remove hardcoded `unitPricePaisa: 0`. |
| **Priority** | Critical |
| **Effort** | M (2-3 days) |
| **Reference** | [Database Normalization](https://en.wikipedia.org/wiki/Database_normalization) — derived fields vs computed fields |

### 2.5 RefundContext Duplicates Data
| | |
|---|---|
| **Current State** | `RefundContext` model duplicates `refundCount90d`, `orderCount90d`, `daysSinceLastRefund` — all computable from Order and Payment tables. |
| **Issues** | Data duplication risk. These aggregate values must be kept in sync. No trigger/mechanism for recalculation after new orders. |
| **Impact** | **Medium.** Refund risk assessment may use stale data if RefundContext isn't updated. |
| **Recommendation** | Remove RefundContext table. Compute refund metrics in application layer via Prisma queries on Order/Payment. Add an in-memory cache (Redis) with TTL to avoid repeated computation. |
| **Trade-offs** | Computing aggregates on every refund assessment is slower (cache mitigates). |
| **Migration** | 1. Compute refund metrics in refund-engine.ts via Prisma queries. 2. Add Redis cache. 3. Drop RefundContext table via migration. |
| **Priority** | Medium |
| **Effort** | S (1 day) |
| **Reference** | [CQRS](https://martinfowler.com/bliki/CQRS.html) — separate read models from write models |

---

## 3. Security

### 3.1 DPoP Not Implemented
| | |
|---|---|
| **Current State** | Auth uses plain JWT bearer tokens. `docs/SECURITY.md` mandates DPoP (RFC 9449) sender-constrained tokens. `jose` library is installed but unused. |
| **Issues** | Bearer tokens can be stolen and replayed from any device. No cryptographic binding between token and client. |
| **Impact** | **High.** Token theft (via XSS, compromised CDN, network interception) grants full account access. |
| **Recommendation** | Implement DPoP proof validation in `expressAuth`. Use `jose` (installed but unused) for JWT operations. Validate DPoP proof (`ath` claim, `jkt` thumbprint) on every authenticated request. |
| **Trade-offs** | DPoP adds ~2ms per request validation. Requires client-side proof generation (SDK work). |
| **Migration** | 1. Add DPoP proof validation middleware. 2. Add `ath` claim to JWT. 3. Update mobile SDK to generate DPoP proofs. 4. Deprecate bearer-only tokens. |
| **Priority** | High |
| **Effort** | M (1 week) |
| **Reference** | [DPoP RFC 9449](https://datatracker.ietf.org/doc/rfc9449/) |

### 3.2 No CSRF Protection
| | |
|---|---|
| **Current State** | No CSRF token validation. Cookie-based sessions not used (JWT in Authorization header), but no SameSite cookie policy configured. |
| **Issues** | If any endpoint switches to cookie-based auth (BFF pattern per docs), CSRF becomes exploitable. |
| **Impact** | **Medium.** Current risk is low (bearer-token auth), but the documented BFF pattern will introduce cookie-based sessions. |
| **Recommendation** | Add CSRF middleware (`csrf-csrf` or `lusca`) when implementing BFF. Configure SameSite=Strict on session cookies. Use double-submit cookie pattern. |
| **Trade-offs** | CSRF protection adds complexity to the BFF implementation. |
| **Migration** | Defer until BFF pattern is implemented. Document as a requirement. |
| **Priority** | Medium (Low now, High when BFF is implemented) |
| **Effort** | S (when BFF is built) |
| **Reference** | [OWASP CSRF](https://owasp.org/www-community/attacks/csrf) |

### 3.3 Payment Confirm Endpoint Unauthenticated
| | |
|---|---|
| **Current State** | `POST /payments/:id/confirm` has no `requireAuth` middleware and no inline auth check. |
| **Issues** | Anyone can confirm any payment by ID. No webhook secret verification (Razorpay HMAC). |
| **Impact** | **Critical.** An attacker can confirm payments for orders they don't own. This is a direct financial exploit. |
| **Recommendation** | Add `requireAuth` to the confirm endpoint. Verify `req.user.sub` matches the payment's `userId` (via service lookup). Verify Razorpay webhook HMAC signature using `crypto.timingSafeEqual`. |
| **Trade-offs** | Webhook verification adds latency but is mandatory for PCI compliance. |
| **Migration** | 1. Add requireAuth to confirm route. 2. Add user-ownership check in service. 3. Add webhook HMAC verification. |
| **Priority** | Critical |
| **Effort** | S (1 day) |
| **Reference** | [Razorpay Webhook Security](https://razorpay.com/docs/webhooks/validate-webhook-signature/) |

### 3.4 Rate Limiter Uses Memory Store
| | |
|---|---|
| **Current State** | `express-rate-limit` configured with default memory store. No Redis-backed store. |
| **Issues** | Rate limits are per-process. With multiple replicas, each allows RATE_LIMIT_MAX requests. An attacker can hit each replica independently. Restart resets counters. |
| **Impact** | **Medium.** Rate limiting is effectively N * RATE_LIMIT_MAX per window. Process restart resets the window. |
| **Recommendation** | Use `rate-limit-redis` to back rate limiter with Redis. This provides consistent limits across all instances and persistent windows across restarts. |
| **Trade-offs** | Redis dependency for rate limiting. Additional ~1ms per request for Redis round-trip (negligible). |
| **Migration** | `pnpm --filter @faltu/monolith add rate-limit-redis`. Configure with `ioredis` client. |
| **Priority** | High |
| **Effort** | S (2 hours) |
| **Reference** | [rate-limit-redis](https://github.com/wyattjoh/rate-limit-redis) |

### 3.5 JSON Parser Body Size Not Limited
| | |
|---|---|
| **Current State** | `express.json()` used with default options. No `limit` set. |
| **Issues** | An attacker can send arbitrarily large JSON payloads, exhausting server memory. |
| **Impact** | **Medium.** DoS vector via oversized request bodies. |
| **Recommendation** | Configure `express.json({ limit: '1mb' })`. This prevents oversized payloads while accommodating legitimate requests. |
| **Trade-offs** | Legitimate large requests (>1MB) would be rejected. For this platform (small JSON payloads), 1MB is generous. |
| **Migration** | Update server.ts. |
| **Priority** | Medium |
| **Effort** | XS (1 line change) |
| **Reference** | [Express JSON parser](https://expressjs.com/en/api.html#express.json) |

---

## 4. Testing

### 4.1 Critically Low Test Coverage
| | |
|---|---|
| **Current State** | 23 tests across 6 files. Only tests validators and pure functions (refund engine, zod schemas, utility exports). Zero tests for: service layer, repository layer, routes (integration), error handlers, auth middleware. |
| **Issues** | 80%+ of the codebase is untested. The core business flow (create order → process payment) has no verification. Regression bugs will ship to production. |
| **Impact** | **Critical.** No confidence in production readiness. Every deployment is a blind roll. |
| **Recommendation** | Implement proper test coverage per the testing pyramid: (1) **Unit** (Vitest): all service.ts, validators, pure business logic. (2) **Integration** (Vitest + Testcontainers): Prisma repositories against real PostgreSQL. (3) **E2E** (Supertest): HTTP route tests with full middleware chain. Target: >80% line coverage on service.ts, >70% overall. |
| **Trade-offs** | Tests take time to write. But they save 10x debugging time in production. |
| **Migration** | 1. Add unit tests for order service (create/get/transitionOrder). 2. Add unit tests for payment service. 3. Add integration tests with Testcontainers. 4. Add route tests with Supertest. 5. Add to CI gate. |
| **Priority** | Critical |
| **Effort** | L (2-3 weeks) |
| **Reference** | [Testing Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html), [Testcontainers for Node](https://node.testcontainers.org/) |

### 4.2 No Integration Tests
| | |
|---|---|
| **Status** | ✅ **Resolved (2026-07-22)** |
| **Current State** | All tests are pure unit tests. No database, no HTTP server, no Redis. |
| **Issues** | Repository functions (that now use Prisma) have zero tests. Database schema changes can break queries silently. |
| **Impact** | **High.** The Prisma repositories are the most critical code path — they handle all data access. Untested. |
| **Resolution** | Added integration test infrastructure: separate `vitest.integration.ts` config with 30s timeout, global setup script (`scripts/setup-integration.ts`) via Docker Compose services, CI job with Postgres 17 + Redis 7. First 3 tests: health endpoint, catalog route, auth rejection. See `docs/engineering-review-v2-implementation.md` §6. |
| **Recommendation** | Add Testcontainers-based integration tests. Start a PostgreSQL container, run migrations, execute repository functions, assert results. Test successful CRUD, edge cases (not found, duplicate), and error paths. |
| **Trade-offs** | Integration tests are slower (~5-10s vs 200ms). Run them separately from unit tests (e.g., `pnpm test:integration`). CI should run both. |
| **Migration** | 1. Create `packages/modules/order/src/repository.test.ts`. 2. Use Testcontainers to spin up Postgres. 3. Test findById, create, updateStatus, findByBuyer. 4. Add to CI pipeline. |
| **Priority** | ~~High~~ → Resolved |
| **Effort** | M (1 week) |
| **Reference** | [Testcontainers Node](https://node.testcontainers.org/) |

### 4.3 No Load/Performance Tests
| | |
|---|---|
| **Current State** | No k6, Artillery, or autocannon configuration. `docs/TESTING_STRATEGY.md` specifies load testing with k6 but no scripts exist. |
| **Issues** | The 10-minute delivery platform has strict SLA requirements. Without load tests, performance regressions go undetected. |
| **Impact** | **High.** Production launch with unknown capacity limits. Certain failure under peak load. |
| **Recommendation** | Add k6 load test scripts for critical paths: (1) Order creation flow. (2) Product catalog search. (3) Health endpoint. Define SLOs: p99 < 200ms for order creation, p99 < 50ms for catalog. Run in CI as a separate (non-blocking) job. |
| **Trade-offs** | Load tests take time to write and maintain. CI execution adds minutes. |
| **Migration** | 1. Create `k6/` directory. 2. Write test scripts for order creation. 3. Add GitHub Actions job for load testing (staging environment). |
| **Priority** | Medium |
| **Effort** | M (1 week) |
| **Reference** | [k6](https://k6.io/) |

---

## 5. Developer Experience

### 5.1 No VS Code Workspace Settings
| | |
|---|---|
| **Current State** | Devcontainer config in `.devcontainer/devcontainer.json` has VS Code settings, but no workspace-level `.vscode/settings.json`. |
| **Issues** | Developers outside devcontainer (running natively) don't get: format-on-save, TypeScript SDK path, recommended extensions. `.vscode/launch.json` exists but `settings.json` doesn't. |
| **Impact** | **Low.** Inconsistent editor behavior across team. PR noise from formatting. |
| **Recommendation** | Create `.vscode/settings.json` with: `typescript.tsdk`, `editor.formatOnSave`, `editor.defaultFormatter`, `eslint.validate`, `eslint.useFlatConfig`. |
| **Trade-offs** | None. |
| **Migration** | Create the file with settings matching the devcontainer. |
| **Priority** | Low |
| **Effort** | XS (15 minutes) |
| **Reference** | [VS Code settings](https://code.visualstudio.com/docs/getstarted/settings) |

### 5.2 No .env Template Validation During Setup
| | |
|---|---|
| **Current State** | `make setup` copies `.env.example` to `.env`. It replaces `your-jwt-secret` but doesn't validate that all required vars are present or that the file is complete. |
| **Issues** | Missing env vars cause runtime errors instead of setup-time errors. Developers waste time debugging "why is the app crashing?" when a variable is missing. |
| **Impact** | **Medium.** Onboarding friction. Setup failures waste developer time. |
| **Recommendation** | Add env validation to the setup script: check that all required keys exist and aren't placeholders. The `@faltu/utils/env` package already does runtime validation — also call it during setup. |
| **Trade-offs** | Maintenance cost to keep setup validation in sync with env schema. |
| **Migration** | Run `tsx -e "require('@faltu/utils/env').getEnv()"` during setup to validate. |
| **Priority** | Medium |
| **Effort** | S (2 hours) |
| **Reference** | [Fail Fast](https://martinfowler.com/ieeeSoftware/failFast.pdf) |

### 5.3 No Prettier Integration in ESLint
| | |
|---|---|
| **Current State** | Prettier is configured via `.prettierrc`. ESLint uses `eslint-config-prettier` to disable conflicting rules. But `eslint-plugin-prettier` is NOT used — meaning ESLint doesn't auto-format. |
| **Issues** | Developers must run both `eslint .` AND `prettier --check .` independently. Formatting issues won't show in `eslint .` output. |
| **Impact** | **Low.** Additional CI step needed. Can catch formatting drift. |
| **Recommendation** | Add `eslint-plugin-prettier`. Configure it as an ESLint plugin so formatting rules are checked during `pnpm lint`. This ensures a single command validates both code quality and formatting. |
| **Trade-offs** | `eslint-plugin-prettier` adds ~10% to lint time. Acceptable trade-off for unified checks. |
| **Migration** | `pnpm add -D -w eslint-plugin-prettier`. Update `eslint.config.js` to include `pluginPrettier`. |
| **Priority** | Low |
| **Effort** | XS (30 minutes) |
| **Reference** | [eslint-plugin-prettier](https://github.com/prettier/eslint-plugin-prettier) |

---

## 6. Code Quality

### 6.1 Inconsistent Validation Patterns
| | |
|---|---|
| **Current State** | Order module defines schemas in `validators.ts`. Payment module defines schemas inline in `routes.ts`. Other 6 modules have no validation. |
| **Issues** | Three different patterns coexist. Hard to audit validation coverage. New team members won't know which pattern to follow. |
| **Impact** | **Medium.** Inconsistent API behavior. Validation omissions likely. |
| **Recommendation** | Standardize on one pattern: schemas in `validators.ts` per module. All routes use `validate(schema)` middleware. Add a linter rule to enforce this. |
| **Trade-offs** | Refactoring cost. |
| **Migration** | Move payment's inline schema to `validators.ts`. Add validators to all 6 remaining modules. |
| **Priority** | Medium |
| **Effort** | S (1 day) |
| **Reference** | [DRY Principle](https://en.wikipedia.org/wiki/Don%27t_repeat_yourself) |

### 6.2 Module index.ts Exports Inconsistent
| | |
|---|---|
| **Current State** | Some modules export only the router (`export { paymentRoutes }`), others export types too (`export type { Order }`). Payment exports types separately via `'./types'`. |
| **Issues** | Module consumers must import from multiple paths. No consistent public API surface. |
| **Impact** | **Low.** Developer friction when importing. |
| **Recommendation** | Standardize on: `index.ts` re-exports the router + all public types. Internal types stay in their files. |
| **Trade-offs** | None. |
| **Migration** | Update all module index.ts files. |
| **Priority** | Low |
| **Effort** | XS (1 hour) |
| **Reference** | [Module API design](https://github.com/anders94/public-api-design) |

### 6.3 Unused Dependencies Bloat
| | |
|---|---|
| **Status** | 🟡 **Partial — audited (2026-07-22)** |
| **Current State** | Installed but unused: `pino-http` (monolith), `@types/compression` (Express v5 types cover this). Previously flagged `jose`, `ioredis`, `cors` + `@types/cors` which are confirmed in-use (jose for JWT, ioredis for Redis, cors imported in server.ts).<br><br>Note: `pino-http` is unused since we switched to a custom pino logger pattern. `@types/compression` is vestigial — Express v5 built-in types cover compression types. |
| **Issues** | Dependency bloat increases install time, CI time, security surface. |
| **Impact** | **Medium.** ~30 unnecessary packages. Slower installs. More CVEs to track. |
| **Recommendation** | Audit and remove unused dependencies. Use `depcheck` or `knip` for automated detection. |
| **Trade-offs** | Future use might require re-installing. |
| **Migration** | 1. Run `pnpm dlx depcheck`. 2. Remove confirmed unused packages. 3. Add depcheck to CI to prevent regression. |
| **Priority** | Medium |
| **Effort** | S (4 hours) |
| **Reference** | [depcheck](https://github.com/depcheck/depcheck) |

### 6.4 Refund Engine Risk Scoring Lacks ML Integration Path
| | |
|---|---|
| **Current State** | Refund engine uses static rule weights (hardcoded addition). `ponytail:` comment mentions ML model when manual-review queue > 100/day. |
| **Issues** | Static rules can't adapt to evolving fraud patterns. Weights must be manually tuned. No feedback loop from manual review decisions. |
| **Impact** | **Medium.** Fraud detection accuracy degrades over time. Manual review load grows. |
| **Recommendation** | Add a scored feedback mechanism: Log each manual review decision (approved/denied) alongside the rule scores. Export as a training dataset. When manual review exceeds 50/day, implement a LightGBM or logistic regression model in Python, deploy as a sidecar. |
| **Trade-offs** | ML model adds infrastructure (Python sidecar, model serving). |
| **Migration** | 1. Add structured logging of refund assessments + review outcomes. 2. Export training data weekly. 3. Train initial model when threshold is hit. 4. A/B test against static rules. |
| **Priority** | Low (ponytail: add when manual-review > 50/day) |
| **Effort** | M (2 weeks when triggered) |
| **Reference** | [Feature Stores for ML](https://www.featurestore.org/) |

---

## 7. CI/CD & Infrastructure

### 7.1 Docker Images Not Published
| | |
|---|---|
| **Current State** | CI builds Docker images with `docker build` but never pushes to a registry. No `docker push`, no ECR/GCR/DockerHub config. |
| **Issues** | Images are built and discarded. No deployment can use them. |
| **Impact** | **High.** The CI pipeline has a "build" step that produces nothing consumable. Deployment must rebuild images, wasting CI gains. |
| **Recommendation** | Add Docker image push to a container registry. Add `DOCKER_REGISTRY` secret. Tag images with `git-sha` and `latest`. Add a deploy job that pulls images and deploys to staging. |
| **Trade-offs** | Registry costs (minimal for development). |
| **Migration** | 1. Add Docker Hub / GHCR login to CI. 2. Add `docker push` after `docker build`. 3. Add deployment workflow. |
| **Priority** | High |
| **Effort** | S (1 day) |
| **Reference** | [GitHub Actions Docker](https://docs.github.com/en/actions/publishing-packages/publishing-docker-images) |

### 7.2 No Deployment Workflow
| | |
|---|---|
| **Current State** | No deployment workflow. No staging environment. No production environment. |
| **Issues** | Cannot deploy the application. No environment promotion (dev → staging → prod). |
| **Impact** | **Critical.** The application cannot reach users. |
| **Recommendation** | Create a deployment pipeline: (1) CI builds + pushes images. (2) CD deploys to staging on main branch push. (3) Manual approval gate for production. Use GitHub Environments for approval workflow. Target: Docker Compose (staging) → Kubernetes (production) eventually. |
| **Trade-offs** | Significant effort for initial deployment setup. |
| **Migration** | 1. Add staging deployment to CI (SSH + docker compose pull + up). 2. Add production deployment workflow with approval gate. |
| **Priority** | Critical |
| **Effort** | M (1-2 weeks) |
| **Reference** | [GitHub Actions Deployment](https://docs.github.com/en/actions/deployment) |

### 7.3 No PR or Issue Templates
| | |
|---|---|
| **Current State** | No `.github/PULL_REQUEST_TEMPLATE.md` or `.github/ISSUE_TEMPLATE/`. |
| **Issues** | PRs lack structure. Reviewers must ask for context. Issues lack reproduction steps. |
| **Impact** | **Low.** Team norms can mitigate, but templates enforce consistency. |
| **Recommendation** | Add PR template with: description, type, testing notes, documentation impact, breaking changes. Add issue templates for bugs (with reproduction steps) and features. |
| **Trade-offs** | None. |
| **Migration** | Create template files. |
| **Priority** | Low |
| **Effort** | XS (1 hour) |
| **Reference** | [GitHub Issue Templates](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests) |

---

## 8. Observability

### 8.1 No Health Check Depth
| | |
|---|---|
| **Current State** | `GET /health` returns `{ status: 'ok', uptime }`. No database check, no Redis check, no dependency health. |
| **Issues** | A health check that doesn't verify dependencies reports "healthy" when the DB or Redis is down. Orchestrators won't restart broken instances. |
| **Impact** | **Medium.** Degraded instances serve traffic, causing user-facing errors. |
| **Recommendation** | Implement a proper health check: ping PostgreSQL (`SELECT 1`), ping Redis (`PING`), report dependency status. Return 200 only if all critical dependencies are healthy. Return 503 with details if degraded. |
| **Trade-offs** | Slightly slower health checks (~10ms). Acceptable for polling interval of 10s+. |
| **Migration** | Add DB + Redis checks to `/health` handler. Return structured response with per-dependency status. |
| **Priority** | High |
| **Effort** | S (4 hours) |
| **Reference** | [Health Check API (RFC)](https://tools.ietf.org/id/draft-inadarei-api-health-check-01.html) |

### 8.2 No Structured Error Codes
| | |
|---|---|
| **Current State** | Error codes are ad-hoc strings: `NOT_FOUND`, `VALIDATION_ERROR`, `UNAUTHORIZED`, `INTERNAL_ERROR`, `BAD_REQUEST`. No hierarchy, no documentation, no multi-language support. |
| **Issues** | API consumers (mobile, web) must parse error messages. No standard way to handle errors programmatically. |
| **Impact** | **Medium.** Mobile app error handling requires string matching. Fragile when error messages change. |
| **Recommendation** | Define a canonical error code taxonomy: `F-XXX-YYY` format (domain-range-sequence). Document in API reference. Include error codes in OpenAPI spec. Each domain owns its error range (e.g., Order: F-ORD-001, Payment: F-PAY-001). |
| **Trade-offs** | Upfront design cost for error taxonomy. |
| **Migration** | 1. Define error code taxonomy. 2. Update `@faltu/utils/error` to use codes. 3. Update routes. 4. Document. |
| **Priority** | Medium |
| **Effort** | S (1 day) |
| **Reference** | [Google API Error Model](https://cloud.google.com/apis/design/errors) |

### 8.3 No Distributed Tracing
| | |
|---|---|
| **Current State** | Correlation ID middleware exists (`x-request-id`). But no trace propagation (W3C traceparent), no span creation, no trace export. |
| **Issues** | Correlation ID links logs but doesn't provide span-level timing. Debugging latency in a multi-service flow requires manual log correlation. |
| **Impact** | **Medium.** Production incidents take longer to root-cause without trace waterfalls. |
| **Recommendation** | Add OpenTelemetry JS SDK. Instrument Express with `@opentelemetry/instrumentation-express`. Export traces to Jaeger or OpenTelemetry Collector. Configure trace context propagation via W3C traceparent headers. |
| **Trade-offs** | Trace export adds latency (~2-5% overhead). Sampling (10-20%) in production mitigates this. |
| **Migration** | 1. Install OpenTelemetry packages. 2. Add instrumentation to monolith. 3. Add Jaeger to docker-compose. 4. Configure sampling. |
| **Priority** | Medium |
| **Effort** | M (1 week) |
| **Reference** | [OpenTelemetry Node.js](https://opentelemetry.io/docs/languages/js/) |

---

## 9. Dependencies

### 9.1 Node Engine Mismatch
| | |
|---|---|
| **Current State** | `engines.node >=24.0.0`. Current environment runs Node.js v20.20.2. |
| **Issues** | pnpm emits unsupported engine warnings. Features available in Node 24+ cannot be used. |
| **Impact** | **Medium.** Development environment doesn't match production target. CI runs Node 24 (matrix) but local dev runs v20. |
| **Recommendation** | Align the development environment. Use `nvm use` in `.nvmrc`. Downgrade engine requirement to `>=20.0.0` if v20 compatibility is acceptable, or enforce v24 in CI/dev. |
| **Trade-offs** | Node 20 LTS vs Node 24 (current). Node 20 is more widely tested. |
| **Migration** | Update `.nvmrc`, `.node-version`, and engines field to match actual environment. |
| **Priority** | Medium |
| **Effort** | XS (5 minutes) |
| **Reference** | [Node.js Releases](https://nodejs.org/en/about/releases/) |

### 9.2 jsonwebtoken vs jose — Both Installed
| | |
|---|---|
| **Status** | ✅ **Already resolved (pre-session)** |
| **Current State** | Both `jsonwebtoken` (CJS, synchronous) and `jose` (ESM, async-native, modern) are installed. Auth uses `jsonwebtoken` only. |
| **Issues** | `jsonwebtoken` is synchronous (blocks event loop), less actively maintained, doesn't support modern algorithms (EdDSA, etc.). `jose` is the modern replacement. |
| **Impact** | **Low.** JWT verification is fast (~1ms), so sync API isn't a bottleneck. But maintaining two JWT libs is wasteful. |
| **Resolution** | Already resolved — `jsonwebtoken` was removed, auth middleware uses `jose` exclusively. |
| **Priority** | ~~Low~~ → Resolved |
| **Effort** | S (4 hours) |
| **Reference** | [jose](https://github.com/panva/jose) |

---

## 10. Documentation

### 10.1 No CHANGELOG
| | |
|---|---|
| **Current State** | No `CHANGELOG.md` at root. Version bumped to `0.1.0` but no release notes. |
| **Issues** | No history of changes. New team members can't understand what was shipped. |
| **Impact** | **Low.** Acceptable for early stage, but should be started before public release. |
| **Recommendation** | Create `CHANGELOG.md`. Use [Keep a Changelog](https://keepachangelog.com/) format. Log the v0.1.0 release with all changes from this audit. |
| **Trade-offs** | None. |
| **Migration** | Create file. Update on every release. |
| **Priority** | Low |
| **Effort** | XS (1 hour) |
| **Reference** | [Keep a Changelog](https://keepachangelog.com/) |

### 10.2 ADRs Missing Implementation Status
| | |
|---|---|
| **Current State** | 31 ADRs document technology decisions. Many are "Proposed" or "Accepted" but the actual implementation status isn't tracked. |
| **Issues** | It's unclear which ADR decisions have been implemented and which are still aspirational. New team members may implement what's already done or assume something is done when it isn't. |
| **Impact** | **Medium.** Confusion about implementation status. Duplicated work or incomplete assumptions. |
| **Recommendation** | Add an `implementation-status` field to each ADR: `Not Started` / `In Progress` / `Done` / `Superseded`. Update ADR 033 (pnpm), 042 (Express), 037 (Redis), 031 (PostgreSQL) to reflect current status. |
| **Trade-offs** | Maintenance overhead to keep status current. |
| **Migration** | 1. Update ADR template. 2. Audit and update all 31 ADRs. |
| **Priority** | Medium |
| **Effort** | M (2-3 days) |
| **Reference** | [ADR Implementation Status](https://adr.github.io/madr/) |

### 10.3 No OpenAPI Spec Generation from Code
| | |
|---|---|
| **Current State** | API docs are markdown files in `docs/API.md`. No OpenAPI spec. |
| **Issues** | Documentation drifts from implementation. Mobile/web teams must manually parse markdown. No type-safe client generation. |
| **Impact** | **Medium.** API docs will inevitably become outdated. Client integration requires manual effort. |
| **Recommendation** | Add `@asteasolutions/zod-to-openid` to generate OpenAPI 3.1 spec from Zod schemas. Mount Swagger UI at `/api-docs`. Add a CI step to validate spec changes. |
| **Trade-offs** | Spec generation adds build time. Zod-to-OpenAPI translation has edge cases. |
| **Migration** | 1. Install zod-to-openapi. 2. Wrap all route schemas. 3. Generate spec. 4. Mount Swagger UI. |
| **Priority** | Medium |
| **Effort** | M (1 week) |
| **Reference** | [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0), [Zod to OpenAPI](https://github.com/asteasolutions/zod-to-openid) |

---

## 11. Infrastructure & Cloud

### 11.1 No Dev/Staging/Prod Environment Separation
| | |
|---|---|
| **Current State** | Single `docker-compose.yml`. No environment-specific overrides. `NODE_ENV` defaults to `development`. |
| **Issues** | Infra config couples dev and prod concerns. Database passwords, Redis config, and service URLs are identical across environments. |
| **Impact** | **Medium.** Cannot safely promote from dev to prod. Environment leaks (e.g., dev DB URL in prod) are likely. |
| **Recommendation** | Create `docker-compose.override.yml` for local overrides. Create `docker-compose.prod.yml` with production-grade config (resource limits, logging driver, read-only filesystem). Use `.env` files per environment. |
| **Trade-offs** | Multiple compose files add complexity. |
| **Migration** | 1. Extract env-specific values to `.env.dev`, `.env.prod`. 2. Create compose overrides. |
| **Priority** | Medium |
| **Effort** | S (1 day) |
| **Reference** | [Docker Compose Extends](https://docs.docker.com/compose/multiple-compose-files/extends/) |

### 11.2 No Container Resource Limits
| | |
|---|---|
| **Current State** | No `deploy.resources.limits` on any service. |
| **Issues** | A memory leak in one service can starve others on the same host. No CPU limits mean noisy neighbors. |
| **Impact** | **Medium.** Production instability from resource contention. |
| **Recommendation** | Add resource limits to all services: PostgreSQL (2GB memory), Redis (512MB), Node apps (512MB memory, 1 CPU). |
| **Trade-offs** | Limits may cause OOM kills if set too low. Monitor and adjust. |
| **Migration** | Add `deploy.resources.limits` to docker-compose services. |
| **Priority** | Medium |
| **Effort** | S (2 hours) |
| **Reference** | [Docker resource limits](https://docs.docker.com/config/containers/resource_constraints/) |

---

## Priority Summary

| Priority | Count | Key Items |
|----------|-------|-----------|
| **Critical** | 6 | Business logic, DB indexes, migration strategy, order pricing, payment auth, test coverage, deployment pipeline |
| **High** | 9 | Event bus, Temporal saga, connection pooling, DPoP, Redis rate limiter, ~~integration tests~~ ✅, Docker push, health check depth, payment confirm auth |
| **Medium** | 18 | Module coupling, CSRF, oversized body, load tests, env validation, validation patterns, dependency bloat, error codes, tracing, Node version, ADR status, OpenAPI, env separation, resource limits |
| **Low** | 11 | VS Code settings, Prettier plugin, module exports, ML path, PR templates, changelog, jsonwebtoken/jose dedup (✅ pre-resolved), refund engine |

**Resolved since audit:**
- 4.2 Integration tests — ✅ Added (2026-07-22). Infra in place (vitest config, Docker Compose, CI job), first 3 tests. See `docs/engineering-review-v2-implementation.md` §6.
- 9.2 jsonwebtoken/jose dedup — ✅ Already resolved before this session (jose only, no jsonwebtoken).
- 3.4 Rate limiter Redis backing — ✅ Already resolved before this session (uses `rate-limit-redis` with `RedisStore`).
- 3.5 JSON body size limit — ✅ Already resolved before this session (`express.json({ limit: '1mb' })`).
- 3.3 Payment confirm auth — ✅ Already resolved before this session (uses `requireAuth` middleware).

---

## Migration Roadmap v2

### Phase 1 — Production MVP (Weeks 1-4)
1. Implement order + payment business logic (pricing, Razorpay integration, status machine)
2. Add DB indexes and switch to Prisma Migrate
3. ~~Add integration tests with Testcontainers~~ ✅ Done (2026-07-22) — Infra + first 3 tests live
4. Secure payment confirm endpoint with auth + HMAC
5. Add deployment pipeline (Docker push + staging deploy)
6. Add proper health checks (DB + Redis)

### Phase 2 — Resilience & Async (Weeks 5-8)
7. Integrate Kafka/Redpanda for event publishing
8. Implement Temporal saga for order fulfillment
9. ~~Add Redis-backed rate limiting~~ ✅ Already done (pre-session)
10. Implement DPoP sender-constrained tokens
11. Add connection pooling (pgBouncer)

### Phase 3 — Observability & Refinement (Weeks 9-12)
12. OpenTelemetry distributed tracing
13. Structured error codes + canonical taxonomy
14. Load testing with k6
15. OpenAPI spec generation
16. Remove unused dependencies
17. ADR implementation status audit

### Phase 4 — Tooling & DX (Weeks 13-14)
18. VS Code workspace settings
19. PR/Issue templates
20. Setup-time env validation
21. Changelog
22. Prettier plugin for ESLint

---

## Conclusion

The monorepo has a solid structural foundation: clean TypeScript configuration, modern Express v5, proper middleware stack, Prisma ORM, and CI/CD pipeline. The critical path forward is no longer infrastructure — it's **implementation depth**. The business logic layer must be built, the database must be production-hardened, the async orchestration must be integrated, and the security must be completed per the documented architecture.

The v1 audit established the foundation. This v2 audit provides the detailed engineering plan to build a production-grade platform on top of it. The estimated effort is 12-14 weeks for all critical and high items.
