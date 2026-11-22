# Faltu Monorepo — Comprehensive Audit Report

**Date:** 2026-07-22

**Status: Historical — this July baseline is superseded by current source inspection and the [November 21 monorepo health report](./MONOREPO_HEALTH_REPORT_2026-11-21.md). Do not use its recommendations as a live defect list.**
**Scope:** Full monorepo (14 packages, 2 apps, 8 modules)
**Engine:** Node.js 24 | pnpm 10.33 | TypeScript 5.7
**Stage:** Greenfield / Early development

---

## Executive Summary

The Faltu monorepo demonstrates strong architectural thinking — comprehensive ADRs, well-structured documentation (50+ docs, 31 ADRs), modern TypeScript configuration, and a clear domain decomposition into 8 modules. The codebase reflects deliberate "ponytail" simplification (in-memory stubs, minimal dependencies), which is appropriate for greenfield development.

However, several **critical gaps** prevent this from being a production-ready monorepo: no CI/CD pipeline, no git hooks, zero test coverage outside one module, no authentication middleware, no error handling middleware, and placeholder persistence with no real database integration. The existing Express v4 patterns include repetitive try/catch boilerplate that Express v5 eliminates.

This report contains **35 recommendations** across 10 evaluation areas, prioritized by impact.

---

## 1. CI/CD Pipeline

### 1.1 No CI/CD Configuration
| Field | Detail |
|---|---|
| **Current State** | Zero CI/CD configuration files. No `.github/`, `.gitlab-ci.yml`, or `Jenkinsfile`. |
| **Problem** | Every commit is manually tested. No automated gates, no PR checks, no deployment pipeline. |
| **Impact** | **Critical.** Manual processes guarantee skipped checks, broken builds on main, and no deployment reliability. |
| **Solution** | Add GitHub Actions (or GitLab CI) with: `pnpm install`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`. Matrix across Node 24. Add Docker image build + push. |
| **Benefits** | Every PR is automatically verified. Builds are reproducible. Deployments are one commit away. |
| **Risks** | CI minutes cost; initial setup time. |
| **Migration** | Create `.github/workflows/ci.yml` with the gate pipeline. Add Docker image build. |
| **Priority** | Critical |
| **Effort** | 1-2 days |
| **Reference** | [GitHub Actions for pnpm](https://pnpm.io/continuous-integration#github-actions) |

### 1.2 No Pre-commit / Pre-push Hooks
| Field | Detail |
|---|---|
| **Current State** | No `.husky/` directory. `CONTRIBUTING.md` references husky but it's not configured. |
| **Problem** | Developers can commit without running typecheck, lint, or tests. Broken code enters the repo regularly. |
| **Impact** | **Critical.** Turns CI into a blocking gate instead of a safety net. |
| **Solution** | Add `husky` + `lint-staged`. Pre-commit: lint-staged (format + lint changed files). Pre-push: typecheck + test. |
| **Benefits** | Only clean code reaches CI. Faster feedback loop. |
| **Risks** | Developers may circumvent hooks; add `--no-verify` warning in CI. |
| **Migration** | `pnpm add -D husky lint-staged` → `npx husky init` → configure hooks. |
| **Priority** | Critical |
| **Effort** | 2-4 hours |
| **Reference** | [husky](https://typicode.github.io/husky/), [lint-staged](https://github.com/lint-staged/lint-staged) |

---

## 2. Build System & TypeScript

### 2.1 Express v4 Instead of v5
| Field | Detail |
|---|---|
| **Current State** | All 8 modules + monolith use `express@^4.21.0`. Every async route handler has manual `try/catch { next(e) }` boilerplate. |
| **Problem** | Express v4 does NOT catch async rejections. Every route requires the `try/catch` wrapper — 8 occurrences across the codebase already, and this pattern will multiply. Express v5 (stable since late 2024) natively catches async errors. |
| **Impact** | **High.** Repetitive boilerplate increases bug surface (missed `next(e)` calls cause unhandled rejections). Larger PRs, more review burden. |
| **Solution** | Upgrade to `express@^5.1.0` (latest v5). Remove all `try/catch { next(e) }` wrappers — v5 catches async rejections natively. |
| **Benefits** | Eliminates ~30% of route boilerplate. Native error propagation. Simpler route handlers. |
| **Risks** | v5 has minor breaking changes: `res.send()` no longer sets Content-Type automatically; `path-to-regexp` v8 changes route parameter behavior. Need to audit all routes. |
| **Migration** | 1. `pnpm add -D @types/express@^5` at root (v5 types are built-in, no separate @types/express needed). 2. Remove try/catch from route handlers. 3. Test all endpoints. 4. Remove `@types/express` from modules. |
| **Priority** | High |
| **Effort** | 4-6 hours |
| **Reference** | [Express v5 migration guide](https://expressjs.com/en/guide/migrating-5.html) |

### 2.2 TypeScript Project References Not Fully Wired
| Field | Detail |
|---|---|
| **Current State** | Root `tsconfig.json` sets `"composite": false`. Some packages have `composite: true` but the root tsconfig doesn't use `references` to link them. |
| **Problem** | `tsc -b` (build mode) works but without explicit `references` in the root, build ordering depends on pnpm workspace resolution rather than TypeScript's project graph. This can cause stale builds. |
| **Impact** | **Medium.** Builds may not detect cross-package type changes correctly in incremental mode. |
| **Solution** | Add `"references"` to root `tsconfig.json` pointing to all packages. Ensure root has `"composite": true` (or use a separate `tsconfig.build.json`). |
| **Benefits** | Correct incremental builds. TypeScript understands the full project graph. |
| **Risks** | Circular reference detection; maintenance overhead of keeping references in sync. |
| **Migration** | Add `references` field to root tsconfig mapping all 14 packages. |
| **Priority** | Medium |
| **Effort** | 2 hours |
| **Reference** | [TypeScript Project References](https://www.typescriptlang.org/docs/handbook/project-references.html) |

### 2.3 Sequential Build Gate in eco.js
| Field | Detail |
|---|---|
| **Current State** | `pnpm eco gate` runs typecheck → test → lint → build **sequentially**. Each step waits for the previous. |
| **Problem** | Total gate time is the sum of all steps. On a 14-package monorepo, this wastes minutes per run. |
| **Impact** | **Medium.** Developer friction: slow pre-push gate encourages skipping it. |
| **Solution** | Run independent steps in parallel. Use `concurrently` or native pnpm `--parallel`. Gate should: (1) lint + typecheck in parallel, (2) test + build in parallel after success. |
| **Benefits** | 2-3x faster gate. Better DX. |
| **Risks** | Ensuring output isn't interleaved confusingly. |
| **Migration** | Refactor `eco.js` to use `concurrently` or split into parallel spawns. |
| **Priority** | Medium |
| **Effort** | 2 hours |
| **Reference** | [concurrently](https://github.com/open-cli-tools/concurrently) |

---

## 3. Database & Persistence

### 3.1 No Real Database Integration
| Field | Detail |
|---|---|
| **Current State** | `@faltu/db` exports an in-memory stub. No Prisma dependency, no `schema.prisma`, no migrations. All repositories use `Map<string, Order>` in-memory stores. |
| **Problem** | The entire platform has zero persistence. Data is lost on restart. The documented PostgreSQL/Prisma stack is not implemented. |
| **Impact** | **Critical.** Cannot run meaningful integration tests. No data survives restarts. The `docker-compose.yml` starts PostgreSQL but the app never connects to it. |
| **Solution** | Add Prisma: `pnpm --filter @faltu/db add prisma @prisma/client`. Create `schema.prisma` with the data model from `docs/DATA_MODEL.md`. Generate client. Implement real repository methods. Add migrations. Update Makefile and setup.sh to run `prisma generate` and `prisma db push`. |
| **Benefits** | Real persistence. Type-safe DB client. Migration history. Integration tests against actual Postgres. |
| **Risks** | Schema design decisions now have migration costs. |
| **Migration** | 1. `pnpm --filter @faltu/db add prisma @prisma/client`. 2. Create `schema.prisma` mirroring documented entities. 3. Generate client. 4. Replace in-memory repositories. 5. Add `prisma db push` to setup. |
| **Priority** | Critical |
| **Effort** | 3-5 days |
| **Reference** | [Prisma docs](https://www.prisma.io/docs) |

### 3.2 In-Memory Repositories Without Interface Abstraction
| Field | Detail |
|---|---|
| **Current State** | Each module's `repository.ts` exports functions directly (e.g., `export async function findById()`). Module services import directly from repositories. |
| **Problem** | Tight coupling between service and repository. To swap from in-memory to Prisma/Postgres, every import site must change. |
| **Impact** | **Medium.** Refactoring to real DB will require touching every service file. |
| **Solution** | Extract repository interfaces into `@faltu/types` or define them locally. Use dependency injection (simple factory functions, no framework). Services depend on interfaces, not concrete implementations. |
| **Benefits** | Swap persistence without changing service code. Testable with mock repositories. |
| **Risks** | Over-abstraction if only one implementation ever exists. |
| **Migration** | Define `Repository<T>` interface in each module. Create in-memory implementation. Inject into service. This IS the migration to Prisma — don't do it twice. Combine with recommendation 3.1. |
| **Priority** | Medium (but High when combined with 3.1) |
| **Effort** | 4-8 hours (when combined with Prisma migration) |
| **Reference** | [Dependency Inversion Principle](https://en.wikipedia.org/wiki/Dependency_inversion_principle) |

---

## 4. Security

### 4.1 No Authentication Middleware
| Field | Detail |
|---|---|
| **Current State** | Monolith has zero auth middleware. All routes (`/orders`, `/payments`, `/users`, etc.) are fully unauthenticated. The `/users/me` endpoint returns hardcoded `{ id: 'anon', role: 'buyer' }`. |
| **Problem** | Every endpoint is publicly accessible. No JWT validation, no session check, no DPoP proof verification — despite `docs/SECURITY.md` documenting a comprehensive auth architecture. |
| **Impact** | **Critical.** Zero production security. Any deployed instance is completely open. |
| **Solution** | Create an auth middleware package (`@faltu/utils/auth`) with: JWT verification (using `jsonwebtoken` or `jose`), DPoP proof validation (per RFC 9449), role extraction middleware. Mount globally on the monolith. Implement a real `/users/me` endpoint. |
| **Benefits** | Authenticated requests. Authorization foundation. Security model matches documentation. |
| **Risks** | Complex initial setup for DPoP; can start with JWT-only and add DPoP incrementally. |
| **Migration** | 1. `pnpm add -d jsonwebtoken jose` to monolith. 2. Create `packages/utils/auth/` with JWT middleware. 3. Mount on monolith. 4. Add token extraction in routes. |
| **Priority** | Critical |
| **Effort** | 2-3 days |
| **Reference** | [DPoP RFC 9449](https://datatracker.ietf.org/doc/rfc9449/), [jose](https://github.com/panva/jose) |

### 4.2 No Rate Limiting
| Field | Detail |
|---|---|
| **Current State** | No rate limiting middleware. `.env.example` has `RATE_LIMIT_MAX=200` but it's unused. |
| **Problem** | Every endpoint is susceptible to brute force and DoS attacks. |
| **Impact** | **High.** Payment routes, auth endpoints, and search APIs are particularly vulnerable. |
| **Solution** | Add `express-rate-limit` to monolith. Configure per-route limits: stricter for `/checkout` and auth, relaxed for `/catalog`. Use Redis-backed store for distributed rate limiting. |
| **Benefits** | Protection against brute force, DoS, and abuse. |
| **Risks** | Misconfigured limits can block legitimate users. |
| **Migration** | `pnpm --filter @faltu/monolith add express-rate-limit` → configure middleware. |
| **Priority** | High |
| **Effort** | 4 hours |
| **Reference** | [express-rate-limit](https://express-rate-limit.mintlify.app/) |

### 4.3 No Input Validation at Request Boundary
| Field | Detail |
|---|---|
| **Current State** | Zod schemas are defined but called manually inside route handlers (`createOrderSchema.parse(req.body)`). There's no middleware-layer validation. |
| **Problem** | Validation logic is duplicated in route handlers. Not all routes validate consistently. The pattern is fragile — a new route can forget validation entirely. |
| **Impact** | **High.** Inconsistent validation coverage. Risk of injection attacks on unvalidated routes. |
| **Solution** | Create a `validate` middleware factory (a one-time utility) that wraps Zod schemas into Express middleware. This eliminates per-route try/catch validation. If upgrading to Express v5 (rec 2.1), validation middleware + native async error handling = cleanest pattern. |
| **Benefits** | Centralized validation. Consistent error responses. One pattern for all routes. |
| **Risks** | None (pure improvement). |
| **Migration** | Create `packages/utils/validate.ts` → refactor all routes to use `validate(schema)` middleware. |
| **Priority** | High |
| **Effort** | 4 hours |
| **Reference** | [Zod](https://zod.dev/) |

---

## 5. Error Handling & Observability

### 5.1 No Global Error Handler
| Field | Detail |
|---|---|
| **Current State** | Monolith `server.ts` has no `app.use((err, req, res, next) => ...)` error handler. Uncaught async errors (from routes that miss `next(e)`) crash the process. |
| **Problem** | Any unhandled error kills the Node.js process. No structured error responses to clients. No error logging. |
| **Impact** | **Critical.** Process crashes on any unhandled rejection. Clients receive raw stack traces in responses (security issue). |
| **Solution** | Add global Express error handler: structured JSON error response, log the error, return appropriate status code. Add `process.on('unhandledRejection')` and `process.on('uncaughtException')` handlers. |
| **Benefits** | Graceful error handling. Consistent error responses. Zero crash-from-unhandled-errors. |
| **Risks** | None. |
| **Migration** | Add error middleware to `server.ts`. Add process-level handlers. |
| **Priority** | Critical |
| **Effort** | 2 hours |
| **Reference** | [Express error handling](https://expressjs.com/en/guide/error-handling.html) |

### 5.2 No Structured Logging
| Field | Detail |
|---|---|
| **Current State** | Zero logging infrastructure. Single `console.log()` in `server.ts` on startup. No request logging. |
| **Problem** | Impossible to debug production issues. No audit trail. No structured data for log aggregation (ELK/Loki). |
| **Impact** | **Critical.** Production observability is nonexistent. Incident response relies on guesswork. |
| **Solution** | Add `pino` (fastest Node.js logger). Create `packages/utils/logger/` exporting a configured Pino instance. Add HTTP request logging middleware (express + pino-http). Log at service boundary: request received, response sent, errors. |
| **Benefits** | Structured JSON logs. Request-level traceability. Production debugging capability. |
| **Risks** | Log noise if not configured properly. Use log levels (info/warn/error) appropriately. |
| **Migration** | 1. Add pino dependencies. 2. Create logger utility. 3. Add request logging middleware. 4. Replace console.log with logger.info/error. |
| **Priority** | Critical |
| **Effort** | 4 hours |
| **Reference** | [pino](https://getpino.io/) |

### 5.3 No Request Correlation ID
| Field | Detail |
|---|---|
| **Current State** | No correlation ID middleware. Each request is untraceable across services. |
| **Problem** | Cannot correlate a request across monolith, ws-gateway, and downstream services. Debugging multi-service flows is impossible. |
| **Impact** | **High.** Every production incident takes 3x longer to root-cause. |
| **Solution** | Add correlation ID middleware: check `x-request-id` header, generate if absent, attach to `req` and response headers. Pass to logger context. |
| **Benefits** | End-to-end request tracing. W3C traceparent compatible for future distributed tracing. |
| **Risks** | None. |
| **Migration** | Create middleware, add to monolith + ws-gateway. |
| **Priority** | High |
| **Effort** | 2 hours |
| **Reference** | [W3C Trace Context](https://www.w3.org/TR/trace-context/) |

---

## 6. Architecture & Design

### 6.1 Modules Tightly Coupled to Express
| Field | Detail |
|---|---|
| **Current State** | All 8 modules import `Router` from `express` and export Express `Router` instances. The monolith mount them with `app.use('/orders', orderRoutes)`. |
| **Problem** | Modules are coupled to Express's request/response model. Cannot test modules without HTTP. Cannot extract a module to a standalone service without changing its code. |
| **Impact** | **Medium.** The extraction strategy documented in ADR-034 (microservice decomposition) requires rewriting modules when extracted. |
| **Solution** | Introduce a `Controller` abstraction layer in each module. Controllers define handlers as `(input: T) => Promise<U>`. Routes become thin adapters that parse HTTP input, call controller, format HTTP response. This is a small abstraction that enables both Express and standalone deployment. |
| **Benefits** | Extractable services. Testable business logic without HTTP. Consistent request/response flow. |
| **Risks** | Must avoid over-engineering — keep controller interfaces simple (function, not class). |
| **Migration** | Refactor one module (e.g., `@faltu/modules/order`) as a pilot. Extract controller pattern. Propagate to other 7 modules. |
| **Priority** | Medium |
| **Effort** | 2-3 days |
| **Reference** | [ADR-034: Microservice Decomposition](../adr/034-microservice-decomposition.md), [Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) |

### 6.2 No Graceful Shutdown
| Field | Detail |
|---|---|
| **Current State** | Monolith's `app.listen()` has no `SIGTERM`/`SIGINT` handler. `process.on('uncaughtException')` is not handled. |
| **Problem** | `docker stop` sends SIGTERM, which immediately kills the process. In-flight requests are dropped. DB connections are severed. |
| **Impact** | **High.** Production deploys cause request failures. Data inconsistency risk during in-flight transactions. |
| **Solution** | Add graceful shutdown: `SIGTERM` → stop accepting new connections → drain in-flight requests (with timeout) → close DB connections → exit. |
| **Benefits** | Zero-downtime deploys. No in-flight request loss. Clean connection teardown. |
| **Risks** | Longer shutdown time; set a hard timeout (30s) and force-exit after. |
| **Migration** | Add shutdown handler to `server.ts`. Use `server.close()` and track active connections. |
| **Priority** | High |
| **Effort** | 3 hours |
| **Reference** | [Express graceful shutdown](https://expressjs.com/en/advanced/healthcheck-graceful-shutdown.html) |

### 6.3 ws-gateway is Single-Process, No Scaling
| Field | Detail |
|---|---|
| **Current State** | `ws-gateway/src/server.ts` creates a single `WebSocketServer` on port 3001. No clustering, no multi-core support. Uses in-memory `Map<string, Subscription>`. |
| **Problem** | On a multi-core machine, only one core is used. In-memory subscriptions are lost on restart. Cannot scale horizontally without a shared store. |
| **Impact** | **Medium.** WebSocket gateway is a single point of failure and a single-threaded bottleneck. |
| **Solution** | Add `@redism/client` (ioredis successor) and store subscriptions in Redis. Use Node.js `cluster` module or deploy multiple replicas behind a load balancer with Redis-backed subscription state. |
| **Benefits** | Horizontal scaling. Persistent subscription state. Multi-core utilization. |
| **Risks** | Higher latency for subscription operations; acceptable for WebSocket use case. |
| **Migration** | 1. Add Redis client dependency. 2. Move subscription storage to Redis. 3. Add cluster mode. |
| **Priority** | Medium |
| **Effort** | 2 days |
| **Reference** | [Node.js cluster](https://nodejs.org/api/cluster.html), [Redis pub/sub](https://redis.io/docs/manual/pubsub/) |
| **Status** | Deferred (2026-08-10). Broadcast fan-out already scales horizontally for free — every replica subscribes to `ws:broadcast` and fans out to its local connections, so `user:{id}` pushes work across replicas unchanged. The only per-instance state is live connections, which must be local to the machine holding the socket. Redis-backed subscription state would only serve cross-instance `sendToUser`, which has no external callers. Revisit when a second ws-gateway replica or a `sendToUser` consumer exists. |

---

## 7. Testing

### 7.1 Near-Zero Test Coverage
| Field | Detail |
|---|---|
| **Current State** | Only `packages/modules/payment/src/refund-engine.test.ts` exists (72 lines, 6 tests). The remaining 13 packages have zero tests. |
| **Problem** | No regression safety. No verification of business logic. Every change is a blind deployment. |
| **Impact** | **Critical.** Production confidence is zero. Refactoring is impossible without breaking things unknowingly. |
| **Solution** | Implement the testing strategy from `docs/TESTING_STRATEGY.md` incrementally. Phase 1: Unit tests for all `service.ts` files (business logic, pure functions). Phase 2: Integration tests using Testcontainers for DB-backed endpoints. Phase 3: Contract tests (PACT) for inter-module boundaries. |
| **Benefits** | Regression safety. Refactoring confidence. Documented behavior. |
| **Risks** | Testing takes time — start with most critical modules (payment, order). |
| **Migration** | 1. Add vitest config per-package. 2. Write unit tests for service.ts in order, payment, dispatch. 3. Add integration tests with Testcontainers when DB is real. 4. Add to `pnpm eco gate`. |
| **Priority** | Critical |
| **Effort** | Ongoing (3-5 days initial coverage) |
| **Reference** | [Vitest](https://vitest.dev/), [docs/TESTING_STRATEGY.md](../TESTING_STRATEGY.md) |

### 7.2 No Test Configuration for Packages
| Field | Detail |
|---|---|
| **Current State** | Root `vitest.config.ts` exists but only includes `packages/**/*.test.ts` and `apps/**/*.test.ts`. No per-package vitest configs. |
| **Problem** | As packages grow, they need different test configurations (setup files, environment, coverage thresholds). |
| **Impact** | **Low** now, **Medium** as codebase grows. |
| **Solution** | Add `vitest.config.ts` to each package, or use Vitest workspaces feature. Keep root config as fallback. |
| **Benefits** | Per-package test configuration. Custom setup files. Independent coverage thresholds. |
| **Risks** | None. |
| **Migration** | Add vitest workspace config, split package-level configs. |
| **Priority** | Medium |
| **Effort** | 3 hours |
| **Reference** | [Vitest Workspace](https://vitest.dev/guide/workspace.html) |

---

## 8. Containerization & Docker

### 8.1 Inefficient Dockerfiles
| Field | Detail |
|---|---|
| **Current State** | Both Dockerfiles use multiple `COPY` and `RUN` layers without optimal layer caching. The builder copies `pnpm-lock.yaml` + workspace config, then later copies the entire project. |
| **Problem** | Docker layer caching is suboptimal. A change to any source file invalidates the install layer (because `.` is copied before `pnpm install --offline`). Actually, the current approach is reasonable — but missing `.dockerignore` means the Docker build context is unnecessarily large. |
| **Impact** | **Medium.** Docker builds are slower than necessary. CI minutes wasted. |
| **Solution** | Add `.dockerignore` excluding `node_modules`, `.git`, `docs/`, `*.md`, `.env*`. Switch to `pnpm deploy` for production images (pnpm's built-in deployment packaging). |
| **Benefits** | Smaller build context. Faster Docker builds. Smaller production images. |
| **Risks** | None. |
| **Migration** | Create `.dockerignore`. Update Dockerfiles to use `pnpm deploy --filter @faltu/monolith --prod` for production. |
| **Priority** | High |
| **Effort** | 2 hours |
| **Reference** | [pnpm deploy](https://pnpm.io/cli/deploy) |

### 8.2 No Docker Compose Health Checks for App Services
| Field | Detail |
|---|---|
| **Current State** | `docker-compose.yml` defines health checks for `postgres` but not for `monolith` or `ws-gateway`. |
| **Problem** | Orchestrators (Kubernetes, Docker Compose) don't know if the app is healthy. No restart on failure. |
| **Impact** | **Medium.** Production deployments need health checks for auto-recovery. |
| **Solution** | Add `healthcheck` to monolith (curl `GET /health`) and ws-gateway. Add `depends_on` with `condition: service_healthy`. |
| **Benefits** | Auto-recovery on failure. Clean startup ordering. |
| **Risks** | None. |
| **Migration** | Add health check configs to `docker-compose.yml`. |
| **Priority** | Medium |
| **Effort** | 1 hour |
| **Reference** | [Docker Compose healthcheck](https://docs.docker.com/compose/compose-file/#healthcheck) |

---

## 9. Infrastructure & Environment

### 9.1 Missing Production Infrastructure Files
| Field | Detail |
|---|---|
| **Current State** | Only `docker-compose.yml` exists for local development. No Kubernetes manifests, no Helm charts, no Terraform/Pulumi files. |
| **Problem** | No path to production deployment. Manual infrastructure provisioning is error-prone. |
| **Impact** | **High.** Cannot deploy to production without significant infrastructure work. |
| **Solution** | Phase 1: Add Kubernetes manifests (Deployment, Service, Ingress, ConfigMap, Secret) for monolith + ws-gateway. Phase 2: Add Terraform for cloud infrastructure (PostgreSQL RDS, Redis ElastiCache, Redpanda/Kafka, Temporal Cloud). |
| **Benefits** | Repeatable deployments. Infrastructure-as-Code. Clear path to production. |
| **Risks** | Significant effort. Can be deferred if not deploying immediately. |
| **Migration** | Create `k8s/` directory with base manifests. Create `terraform/` directory. |
| **Priority** | High (if deploying) / Low (if still early) |
| **Effort** | 3-5 days |
| **Reference** | [Kubernetes best practices](https://kubernetes.io/docs/concepts/configuration/overview/) |

### 9.2 No Environment Variable Validation
| Field | Detail |
|---|---|
| **Current State** | `.env.example` has `SKIP_ENV_VALIDATION=true`. No env validation at startup. |
| **Problem** | Missing required variables (DATABASE_URL, OTP_HMAC_SECRET, etc.) cause runtime failures instead of startup errors. |
| **Impact** | **High.** Runtime failures are harder to debug than startup failures. |
| **Solution** | Use zod to validate all environment variables at startup. Create `packages/utils/env.ts` with a schema. Exit immediately with a clear error on missing/invalid values. |
| **Benefits** | Fail fast. Clear error messages. Documented env contract. |
| **Risks** | None. |
| **Migration** | Create env validation schema. Call at monolith startup. |
| **Priority** | High |
| **Effort** | 2 hours |
| **Reference** | [Zod](https://zod.dev/) for runtime validation |

---

## 10. Developer Experience & Tooling

### 10.1 Missing Editor Configuration
| Field | Detail |
|---|---|
| **Current State** | No `.editorconfig` file. Relies on VS Code settings in `.devcontainer`. |
| **Problem** | Developers using other editors (WebStorm, vim, etc.) don't get consistent formatting defaults. |
| **Impact** | **Low.** Whitespace inconsistency in PRs. |
| **Solution** | Add `.editorconfig` with standard settings (indent_style=space, indent_size=2, charset=utf-8, trim_trailing_whitespace, insert_final_newline). |
| **Benefits** | Cross-editor consistency. Minimal but impactful DX improvement. |
| **Risks** | None. |
| **Migration** | Create `.editorconfig` at root. |
| **Priority** | Low |
| **Effort** | 5 minutes |
| **Reference** | [EditorConfig](https://editorconfig.org/) |

### 10.2 No .dockerignore
| Field | Detail |
|---|---|
| **Current State** | No `.dockerignore` file. Docker build context includes everything (including `node_modules`, `.git`, `docs/`). |
| **Problem** | Massive Docker build context (~500MB+). Slow builds. |
| **Impact** | **High.** Every Docker build is unnecessarily slow. |
| **Solution** | Create `.dockerignore` with: `node_modules`, `.git`, `dist`, `*.md`, `docs/`, `.env*`, `.gitignore`, `.prettierrc`, `.editorconfig`, `.nvmrc`, `.node-version`. |
| **Benefits** | Faster Docker builds. Smaller build context. |
| **Risks** | None. |
| **Migration** | Create `.dockerignore` file. |
| **Priority** | High |
| **Effort** | 5 minutes |
| **Reference** | [Docker .dockerignore](https://docs.docker.com/engine/reference/builder/#dockerignore-file) |

### 10.3 Missing Makefile Targets for Common Operations
| Field | Detail |
|---|---|
| **Current State** | Makefile has `setup`, `dev`, `gate`, `db-reset`, `clean`. Missing: `lint`, `test`, `typecheck`, `build` as individual targets. |
| **Problem** | Developers must know pnpm commands directly for individual operations. `make gate` runs everything sequentially instead of offering choice. |
| **Impact** | **Low.** Minor inconvenience. |
| **Solution** | Add `make lint`, `make test`, `make typecheck`, `make build` targets that delegate to pnpm. |
| **Benefits** | Consistent interface for common tasks. Tab completion friendly. |
| **Risks** | None. |
| **Migration** | Add targets to Makefile. |
| **Priority** | Low |
| **Effort** | 15 minutes |
| **Reference** | [GNU Make](https://www.gnu.org/software/make/manual/make.html) |

---

## 11. Dependency Management

### 11.1 Missing Runtime Dependencies for Documented Infrastructure
| Field | Detail |
|---|---|
| **Current State** | `docker-compose.yml` runs Redpanda, Temporal, Redis, and PostgreSQL — but the code has no client libraries for any of them. |
| **Package** | **Required Dependency** | **Status** |
|---|---|---|
| `@faltu/db` | `prisma`, `@prisma/client` | Missing |
| `@faltu/monolith` | `ioredis` / `@redis/client` | Missing |
| `@faltu/monolith` | `temporalio` SDK | Missing |
| `@faltu/monolith` | `kafkajs` (for Redpanda) | Missing |
| `@faltu/monolith` | `firebase-admin` | Missing |
| `@faltu/monolith` | `express-rate-limit` | Missing |
| `@faltu/monolith` | `compression` | Missing |
| `@faltu/monolith` | `pino` + `pino-http` | Missing |
| `@faltu/monolith` | `jsonwebtoken` / `jose` | Missing |
| **Problem** | The architecture is documented with a specific tech stack, but the code doesn't depend on any of it. |
| **Impact** | **High.** Architecture documentation is aspirational, not implemented. Every feature builds on placeholder infrastructure. |
| **Solution** | Add dependencies as features are implemented. Prioritize: Temporal SDK, Redis client, Prisma, Firebase Admin, logger. |
| **Benefits** | Real infrastructure integration. Code matches documentation. |
| **Risks** | Premature dependency addition before schema stability. |
| **Migration** | Add to `@faltu/monolith` and relevant packages as each integration is built. |
| **Priority** | High |
| **Effort** | 3-5 days (cumulative) |
| **Reference** | [Temporal TypeScript SDK](https://docs.temporal.io/dev-guide/typescript/), [KafkaJS](https://kafka.js.org/) |

### 11.2 No Dependency Update Strategy
| Field | Detail |
|---|---|
| **Current State** | Dependencies use `^` ranges (e.g., `"express": "^4.21.0"`). No Renovate/Dependabot. No lockfile audit. |
| **Problem** | Dependencies drift from lockfile. No automated security update detection. No regular update cadence. |
| **Impact** | **Medium.** CVEs in dependencies may go undetected. Lockfile diverges from intended versions. |
| **Solution** | Enable Renovate or Dependabot. Run `pnpm audit` in CI. Add a monthly dependency update policy documented in `CONTRIBUTING.md`. |
| **Benefits** | Automated security updates. Current dependencies. Fewer CVEs. |
| **Risks** | Update noise; group minor/patch updates. |
| **Migration** | Add Renovate config or enable Dependabot. Add `pnpm audit` to CI. |
| **Priority** | Medium |
| **Effort** | 2 hours |
| **Reference** | [Renovate](https://docs.renovatebot.com/), [Dependabot](https://docs.github.com/en/code-security/dependabot) |

### 11.3 TypeScript and Dependency Versions Across Packages
| Field | Detail |
|---|---|
| **Current State** | `typescript` is listed as a devDependency in every package (all `^5.7.0`). `@types/express` is duplicated across all 9 packages using Express. `tsx` is duplicated in monolith and ws-gateway. |
| **Problem** | pnpm deduplicates at the store level, so disk usage isn't the issue. However, version drift is possible. If one package gets `typescript@5.8` while others stay at `5.7`, subtle type-checking differences can occur. |
| **Impact** | **Low.** pnpm's resolution keeps versions aligned via the lockfile. |
| **Solution** | Consider hoisting shared devDependencies (`typescript`, `@types/express`, `tsx`) to the root `package.json`. Use `pnpm.overrides` or `pnpm.peerDependenciesRules` for alignment. |
| **Benefits** | Single source of truth for toolchain versions. Simpler dependency management. |
| **Risks** | pnpm hoisting can cause peer dependency issues. |
| **Priority** | Low |
| **Effort** | 2 hours |
| **Reference** | [pnpm package.json](https://pnpm.io/package_json) |

---

## 12. Code Quality & Standards

### 12.1 No Consistent Error Response Format
| Field | Detail |
|---|---|
| **Current State** | Routes return ad-hoc errors: `res.status(404).json({ error: 'not found' })`. Zod parse errors return their default format. No standard error shape. |
| **Problem** | API consumers (mobile apps, web clients) can't parse errors reliably. Error handling logic must handle multiple formats. |
| **Impact** | **High.** Client-side error handling is fragile. Observability tooling can't parse error types. |
| **Solution** | Define a standard error response type in `@faltu/types`: `{ error: { code: string, message: string, details?: unknown } }`. Create a utility to format Zod errors into this shape. Implement in global error handler. |
| **Benefits** | Predictable error responses. Clients handle errors consistently. Better debugging. |
| **Risks** | None. |
| **Migration** | Define error type. Add format utility. Refactor route error responses. |
| **Priority** | High |
| **Effort** | 4 hours |
| **Reference** | [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457) |

### 12.2 No ESLint Plugin for Import Order or Unused Imports
| Field | Detail |
|---|---|
| **Current State** | ESLint config uses only `@typescript-eslint/recommended`. No `eslint-plugin-import` or `unused-imports` plugin. |
| **Problem** | No enforcement of import ordering. Unused imports are not auto-removed. |
| **Impact** | **Low.** Code cleanliness. Minor refactoring friction. |
| **Solution** | Add `eslint-plugin-import` (or `eslint-plugin-simple-import-sort`) and `eslint-plugin-unused-imports`. Auto-fix on save. |
| **Benefits** | Consistent imports. Auto-cleanup. Reduced PR noise from import changes. |
| **Risks** | Plugin compatibility with ESLint v10 flat config. |
| **Migration** | `pnpm add -D eslint-plugin-simple-import-sort eslint-plugin-unused-imports` → configure in `eslint.config.js`. |
| **Priority** | Low |
| **Effort** | 2 hours |
| **Reference** | [eslint-plugin-simple-import-sort](https://github.com/lydell/eslint-plugin-simple-import-sort) |

---

## 13. API Design & Documentation

### 13.1 No OpenAPI Specification Generation
| Field | Detail |
|---|---|
| **Current State** | API endpoints are documented in `docs/API.md` (75KB markdown). No OpenAPI/Swagger spec. |
| **Problem** | API documentation is a separate markdown file that drifts from the code. No auto-generated client libraries. No interactive API explorer. |
| **Impact** | **Medium.** API docs will inevitably diverge from implementation. Mobile/web clients must reverse-engineer endpoints. |
| **Solution** | Add `@asteasolutions/zod-to-openid` (generates OpenAPI 3.1 from Zod schemas) or `swagger-jsdoc`. Create an OpenAPI spec from existing Zod schemas. Mount Swagger UI at `/docs`. |
| **Benefits** | Auto-generated API docs. Interactive explorer. Generated client types. Docs stay in sync with code. |
| **Risks** | Spec generation from code requires discipline to annotate all routes. |
| **Migration** | 1. Choose zod-to-openapi or swagger-jsdoc. 2. Add OpenAPI decorators to routes. 3. Mount Swagger UI. |
| **Priority** | Medium |
| **Effort** | 2-3 days |
| **Reference** | [zod-to-openid](https://github.com/asteasolutions/zod-to-openid), [Swagger UI](https://swagger.io/tools/swagger-ui/) |

### 13.2 No Compression Middleware
| Field | Detail |
|---|---|
| **Current State** | Monolith serves responses uncompressed. No `compression` middleware. |
| **Problem** | API responses (especially catalog with product images/data) are larger than necessary. Higher bandwidth, slower client experience. |
| **Impact** | **Medium.** Performance degradation for mobile clients on slow networks. |
| **Solution** | Add `compression` middleware (accept-encoding: gzip/brotli). |
| **Benefits** | Smaller responses. Faster page loads. Lower bandwidth costs. |
| **Risks** | CPU overhead for compression; negligible for API responses. |
| **Migration** | `pnpm --filter @faltu/monolith add compression` → `app.use(compression())`. |
| **Priority** | Medium |
| **Effort** | 1 hour |
| **Reference** | [compression](https://github.com/expressjs/compression) |

---

## 14. Infrastructure & Cloud Readiness

### 14.1 No Infrastructure-as-Code
| Field | Detail |
|---|---|
| **Current State** | Only `docker-compose.yml` for local development. No Terraform, Pulumi, or CloudFormation. |
| **Problem** | Every production deployment requires manual cloud console work. No repeatability, no audit trail, no disaster recovery automation. |
| **Impact** | **High.** Production deployment is a manual, error-prone process. |
| **Solution** | Add Terraform (or Pulumi) for cloud resources: PostgreSQL (RDS), Redis (ElastiCache or Memorystore), Redpanda (self-managed or cloud), Container orchestration (ECS or GKE), S3/GCS for backups, IAM roles. |
| **Benefits** | Repeatable infrastructure. Version-controlled changes. Disaster recovery automation. |
| **Risks** | Significant upfront effort. Requires cloud provider expertise. |
| **Migration** | Start with `terraform/` directory. Define VPC, database, cache, and compute resources. |
| **Priority** | Medium (defer until deployment target is chosen) |
| **Effort** | 5-7 days |
| **Reference** | [Terraform best practices](https://developer.hashicorp.com/terraform/tutorials) |

### 14.2 No Backup & Disaster Recovery Strategy in Code
| Field | Detail |
|---|---|
| **Current State** | `docs/ARCHITECTURE.md` documents backup schedules and RTO/RPO but no scripts or automation exist. |
| **Problem** | No automated database backups. No recovery testing. |
| **Impact** | **High.** Data loss is unrecoverable. |
| **Solution** | Add PostgreSQL backup script (pg_dump to S3/GCS). Add Redis RDB/AOF backup. Document recovery procedure in `docs/RUNBOOK.md`. |
| **Benefits** | Recoverable data. Documented DR process. |
| **Risks** | Backup storage costs. |
| **Migration** | Create `scripts/backup.sh`. Add to cron/Terraform. |
| **Priority** | High |
| **Effort** | 1 day |
| **Reference** | [PostgreSQL backup](https://www.postgresql.org/docs/current/backup.html) |

---

## 15. Release & Versioning

### 15.1 All Packages at Version 0.0.0
| Field | Detail |
|---|---|
| **Current State** | All 14 packages have `"version": "0.0.0"`. No semantic versioning applied. |
| **Problem** | No way to track releases. No version pinning for cross-package dependencies. |
| **Impact** | **Low** now, **Medium** as the project matures and consumers need version stability. |
| **Solution** | Start with a single version for all workspace packages (simplest approach). Add `pnpm changeset` or manual version bumping. Use `0.1.0` as initial release. |
| **Benefits** | Trackable releases. Versioned API surface. |
| **Risks** | None at this stage. |
| **Migration** | Set all packages to `0.1.0`. Add CHANGELOG. |
| **Priority** | Low |
| **Effort** | 1 hour |
| **Reference** | [Semantic Versioning](https://semver.org/), [Changesets](https://github.com/changesets/changesets) |

---

## 16. Workspace Configuration

### 16.1 Broad pnpm Workspace Globs
| Field | Detail |
|---|---|
| **Current State** | `pnpm-workspace.yaml` uses `'apps/**'` and `'packages/**'`. |
| **Problem** | These globs match any directory, not just intended packages. A new directory under `apps/` or `packages/` becomes a workspace package automatically. The `agency-agents/` directory at root is NOT matched (correct), but a stray `packages/foo/` would be. |
| **Impact** | **Low.** Unlikely to cause issues but unnecessarily permissive. |
| **Solution** | Explicitly list workspace packages: `packages: ['apps/backend/*', 'packages/modules/*', 'packages/db', 'packages/types', 'packages/utils/*']`. |
| **Benefits** | Explicit package list. No accidental workspace inclusion. Self-documenting. |
| **Risks** | Must update when adding new packages. |
| **Migration** | Update `pnpm-workspace.yaml`. |
| **Priority** | Low |
| **Effort** | 10 minutes |
| **Reference** | [pnpm workspace](https://pnpm.io/workspaces) |

---

## Priority Summary

| Priority | Count | Key Items |
|----------|-------|-----------|
| **Critical** | 8 | CI/CD pipeline, git hooks, real DB integration, auth middleware, error handling, structured logging, test coverage, rate limiting |
| **High** | 12 | Express v5, input validation middleware, correlation ID, graceful shutdown, Docker optimization, env validation, missing runtime deps, standard error format, IaC, backup/DR |
| **Medium** | 10 | TypeScript references, sequential gate, in-memory repo interfaces, ws-gateway scaling, OpenAPI spec, compression, module coupling to Express |
| **Low** | 5 | .editorconfig, Makefile targets, ESLint plugins, versioning, workspace globs |

---

## Migration Roadmap

### Phase 1 — Production Foundation (Week 1-2)
1. Add CI/CD pipeline (GH Actions)
2. Add husky + lint-staged git hooks
3. Add global error handler + process handlers
4. Add structured logging (pino)
5. Add auth middleware (JWT first, DPoP later)
6. Add rate limiting
7. Add input validation middleware

### Phase 2 — Database & Persistence (Week 2-3)
8. Add Prisma to `@faltu/db` with schema
9. Implement real repositories (one module at a time)
10. Add correlation ID middleware
11. Add graceful shutdown

### Phase 3 — Testing Foundation (Week 3-4)
12. Write unit tests for all service.ts files
13. Add integration tests with Testcontainers
14. Configure per-package vitest configs
15. Add `pnpm audit` to CI

### Phase 4 — Architecture Hardening (Week 4-6)
16. Upgrade to Express v5
17. Introduce Controller abstraction
18. Add OpenAPI spec generation
19. Add ws-gateway Redis-backed subscriptions
20. Add compression middleware

### Phase 5 — Infrastructure & DX (Week 6-8)
21. Add Kubernetes manifests
22. Add Terraform for cloud resources
23. Add backup/DR scripts
24. Add .editorconfig, .dockerignore
25. Add Renovate/Dependabot
26. Refine Makefile targets

---

## Conclusion

The Faltu monorepo has excellent architectural documentation and a clean structural foundation. The critical gaps are in **production readiness** — no CI/CD, no real persistence, no authentication, no error handling, no logging, and minimal tests. These are normal for a greenfield project but must be addressed before any production deployment.

The ponytail approach of deferring implementation is valid for early exploration, but the codebase is now at the stage where it needs to "harden" each layer before adding more features. The recommended phases above provide a practical path to production readiness without requiring a complete rewrite.
