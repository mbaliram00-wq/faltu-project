# Gap Analysis — architecture-2.pdf vs Repository

**Last Updated:** 2026-08-18
**Status: Implemented** — analysis complete; gaps filled per priority (docs first, then small real code seams).

> Source document: `/tmp/opencode/architecture-2.txt` (AI-generated PDF extract, ~3168 lines, 31 sections).
> Referee: code + [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md) + [API.md](../API.md) + [openapi.yml](../openapi.yml).
> The PDF is **not** source of truth. Its own header (§1) declares per-service ports `/v1/*` tables "target unless listed as live in IMPLEMENTATION_STATUS.md" — that caveat is respected below.

## Legend

- ✅ = repo does what the PDF claims (live)
- 🧪 = prototype / partial (gated `ENABLE_PROTOTYPES`, KV, heuristic)
- ❌ = absent; skipped by policy (Stage-2+ declared ❌ in IMPLEMENTATION_STATUS.md) or not worth building
- 🔧 = gap found and **filled** in this pass

---

## 1. Executive Summary / Business Goals (§1–2)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| 10-min delivery p95, Max() parallelisation of prep vs rider transit | ✅ Concept is documented (Delivery Time Equation in CONTEXT.md §6); SLA timer starts at PAYMENT_CONFIRMED | `docs/CONTEXT.md`, `packages/modules/order/src/state-machine.ts` | None |
| 99.9% availability, multi-PSP failover, three-tier fraud, sub-50ms search | 🧪/❌ — availability targets are target design; fraud tiers 1–3 live (rules+ML+LLM advisory); search = PG default + Typesense optional; PSP failover = Razorpay + mock only | `docs/IMPLEMENTATION_STATUS.md` rows (Fraud ML 🧪, Redpanda ✅ dev, HTTPS ❌); `docs/SLA_SLO.md` | None (declared) |
| Single-city launch Gurgaon, 10k concurrent | 🧪 — city config live (`/config/cities`, gurgaon default) but no load validation; 10k concurrency never measured | `packages/modules/config`; `docs/LOAD_TESTING.md` | None |

## 2. System Architecture (§3)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| Modular monolith :3000, WS gateway :3001 | ✅ | `apps/backend/monolith`, `apps/backend/ws-gateway` | None |
| Monolith mounts order/payment/inventory live; dispatch/picker/notification/user/catalog "planned" | ✅ (superset) — order, payment, inventory, dispatch, notification, catalog, cart, config, returns, compliance, payout-settlement, webhooks, moderation all mounted live | `apps/backend/monolith/src/server.ts` mounts | None |
| **Correlation ID: `X-Correlation-ID` uuid-v4 injected by gateway** | **Repo used `X-Request-Id` only** | `server.ts:422-426` (pre-edit); `docs/OBSERVABILITY.md` §5 | 🔧 Middleware now accepts `X-Correlation-ID` (canonical) or `X-Request-Id` (legacy alias), echoes both; OBSERVABILITY.md + API.md updated |
| Gateway responsibilities: CORS, Helmet, rate limit (Redis token bucket), idempotency keys, global error handling | ✅ all live | `server.ts` (helmet/cors/compression, `rate-limit-redis` store, per-endpoint limiters, AppError middleware) | None |
| WS gateway: WS push, channel pub/sub per user | ✅ Redis pub/sub + JWT `?token=` | `apps/backend/ws-gateway/src/gateway.ts` | None |
| Redpanda event bus + DLQ topics per consumer group | 🧪 — Redpanda bus live in dev compose (`faltu.events`, analytics leg, outbox publisher); **no DLQ topics, no dlq-replay cron** | `server.ts:155-230, 2309-2350`; IMPLEMENTATION_STATUS.md Redpanda row | ❌ skipped — DLQ declared target (Redpanda dev-only by policy) |
| Temporal saga orchestration | ❌ Temporal never mounted | IMPLEMENTATION_STATUS.md (`035 Temporal ❌`) | ❌ skipped by policy |
| Firestore real-time fallback | ❌ — WS only | IMPLEMENTATION_STATUS.md | ❌ skipped by policy |

## 3. Technology Stack (§4)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| Node.js 24 LTS + TypeScript, Express | ✅ engines `node >=24.0.0` | `package.json:6-9` | None |
| PostgreSQL + Redis (state/cache two tiers) | 🧪 — single Redis (state+cache merged); two-tier (`REDIS_STATE_URL`/`REDIS_CACHE_URL`) not implemented | `docs/ENV.md:21` | None (repo wins) |
| PgBouncer pool 50, transaction mode | ❌ not deployed | `docs/ENV.md`, compose | ❌ skipped (production infra) |
| Typesense sub-20ms search | 🧪 — Typesense client + RRF live behind flags; PG default | IMPLEMENTATION_STATUS.md (`029 Typesense 🧪`) | None |
| ScyllaDB time-series | ❌ | IMPLEMENTATION_STATUS.md | ❌ skipped by policy |
| Redpanda | ✅ dev compose `platform` profile :19092 | `docs/DEV_INFRA.md`, `packages/modules/event-bus` | None |
| Go/Rust service migration plan | ❌ target design | — | None |

## 4. Component Architecture (§5)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| 5-file service pattern (validators/repository/service/routes/server) | ✅ order module: `validators.ts repository.ts service.ts routes.ts` (+types) | `packages/modules/order/src/` | None |
| 13 core services with per-service ports (:3002 order, :3004 payment, …) | 🧪 — all mounted on monolith :3000; ports are extraction target (PDF §12.2 note agrees) | `server.ts`; `docs/ARCHITECTURE.md` | None |
| Session manager :3028 — 24h TTL, 30min idle, device binding, token family | 🧪 — `@faltu/session-manager` Redis-capable, mounted behind `ENABLE_PROTOTYPES` | `packages/session-manager`; IMPLEMENTATION_STATUS.md | None |
| Payout weekly batch, idempotent, Razorpay payout API, CSV fallback | ✅ live in monolith (`/payouts/weekly`, idempotencyKey, Razorpay payout seam) | `packages/modules/payout-settlement` | None |
| Client apps (8) Expo + @faltu/ui Liquid Design System | 🧪 — Expo shells (`*-mobile`), Vite UIs (`*-web`); no shared `@faltu/ui` package | IMPLEMENTATION_STATUS.md | None |

## 5. Directory Structure (§6)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| `packages/{types,api,ui,utils,resilience,event-bus,location,streaming-sql,order-state-machine,firebase-config,testing-utils,ops-mcp-server}` | Partial — repo has `types, utils, api-client, db, ai-gateway, session-manager, modules/*`; resilience/logging folded into `@faltu/utils`; event-bus lives under `packages/modules/event-bus`; state machine in `packages/modules/order/src/state-machine.ts`; MCP gateway **removed 2026-08** | `packages/`; IMPLEMENTATION_STATUS.md | None (repo layout is truth) |
| 44 ADRs | ✅ 45 ADR files in `docs/adr/` | `docs/adr/` | None (close enough; PDF count stale) |

## 6. Data Flow / Request Lifecycle (§8–9)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| Order lifecycle: validate state machine, append OrderEvent, SLA at PAYMENT_CONFIRMED | ✅ | `packages/modules/order/src/state-machine.ts`, `service.ts`; `docs/ORDER_STATE_MACHINE.md` | None |
| Payment webhook: HMAC-SHA256 `crypto.timingSafeEqual`, dedup via ProcessedWebhook | ✅ | `packages/modules/payment/src/webhook-auth.ts`, `razorpay.ts:155` | None |
| **Order creation idempotency: caller-supplied `Idempotency-Key` (userId+vendorId+totalAmount), 24h TTL** | **❌ absent** — API.md explicitly said "There is no `Idempotency-Key` header support in Stage 1" | `docs/API.md` §16 (pre-edit); `packages/modules/order/src/routes.ts` | 🔧 Implemented: optional `Idempotency-Key` header on `POST /orders` (8–128 chars), Redis `faltu:idem:orders:*` mapping → orderId, 24h TTL, same-buyer replay returns existing order (200), SETNX race-safe; openapi + API.md + matrix + tests updated |
| Payment PSP polling retry (5 retries, 5s→120s backoff) | 🧪 — not implemented as poller; webhook-driven | `packages/modules/payment` | None |
| Rider location: 1 write/5s rate limit, H3 encode, Redpanda publish, stale drops | ✅ live (validated ingest, per-rider 60/min ≈ 1/5s throttle, `location.ping` bus event, map-match daemon) | `packages/modules/dispatch` (location routes), `packages/modules/map-match`; IMPLEMENTATION_STATUS.md | None |

## 7. Auth & Authorization (§10)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| Firebase Auth phone OTP → Passkey (Stage 2) | 🧪 — Firebase **deferred**; live: self-minted HS256 JWT (`/auth/dev-login` non-prod, `/auth/register`), passkey prototype, DPoP bind | `docs/AUTHENTICATION.md:84`; `server.ts` | None (repo doc already honest) |
| RBAC 9 roles (buyer…admin) | ✅ role allowlist (14 roles) + policy enforcer | `server.ts:1123-1125`; `packages/modules/policy` | None |
| Session: 24h absolute TTL, 30min idle, device binding, token family revocation | 🧪 session-manager prototype (Redis-capable, not product) | IMPLEMENTATION_STATUS.md | None |
| Service-to-service mTLS / pre-shared keys | ❌ — in-process module calls; no mTLS | — | ❌ skipped (monolith design) |

## 8. Database Design (§11)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| PostgreSQL source of truth, paisa integers, scoped Prisma, no cross-service DB | ✅ (ADR-005/013 enforced) | `packages/db/prisma/schema.prisma`; `docs/DATA_MODEL.md` | None |
| SLATimer entity, cron sweep | ❌ — SLA minutes from city config (`getSlaMinutes`), no timer table | `server.ts:901-911` | None (not needed; repo model simpler and honest) |
| Debezium CDC → Redpanda | ❌ — polling outbox publisher instead (order_events → `order.transitions`, 5s) | `server.ts:2309-2350` | None (equivalent seam; CDC is Stage-2 target) |
| Avro schema registry | ❌ JSON only | IMPLEMENTATION_STATUS.md | ❌ skipped (Stage 2) |
| Partitioning (pg_partman, per-city Redpanda, ScyllaDB) | ❌ | — | ❌ skipped (Stage 2) |

## 9. API Design (§12)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| `/v1/` prefix | ❌ by design — unversioned Stage-1 paths; check script forbids `/v1/` in OpenAPI | `docs/scripts/check-api-contract.mjs` | None |
| Date-based versioning `Accept-Version` | ✅ live (2026-07-01 deprecated, 2026-08-01 current) | `docs/API_VERSIONING.md`; `server.ts` versioning middleware | None |
| Error format `{ error: { code, message, details } }` | ✅ | `packages/utils/src/error.ts` | None |
| **`/healthz`, `/readyz`, `/livez` probes on every service** | **❌ monolith had only aggregate `/health`** (DB+Redis) | `server.ts` (pre-edit); `docs/API_CONTRACT_MATRIX.md` | 🔧 Implemented `/healthz` (liveness, no deps) + `/readyz` (same gate as `/health`); `/health` kept as operator aggregate. OpenAPI, matrix, API.md updated. `/livez` skipped — startup init is instant in this monolith, no meaningful startup gate |
| PACT consumer contracts in `packages/api/__pacts__/` | ❌ — no `packages/api`; repo uses openapi contract check + matrix | `docs/scripts/check-api-contract.mjs`; matrix "Optional future gates" | None (repo mechanism is stronger for a monolith) |
| Idempotency via `X-Idempotency-Key` | Partial — payout create has `idempotencyKey`; payment webhook dedup via `gatewayTxId`; **order create now idempotent** (see §6) | `packages/modules/payout-settlement/src/routes.ts:20`; `packages/modules/payment` | 🔧 order create filled |

## 10. State Management / Config (§13–14)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| RTK Query `@faltu/api` client-state convention | ❌ — no `@faltu/api`; Vite UIs use fetch + `@faltu/api-client` | `packages/api-client` | None |
| Server stateless; Redis sessions/rate-limit/inventory DECR | ✅ | `server.ts` | None |
| Redis token-bucket rate limiting per-IP + per-user | ✅ (per-endpoint groups: auth 10/min, orders 30/min, cart 100, location 60, admin 30, support 20, webhook 100, public 60, catalog 200, device 120) | `server.ts:557-566`; `docs/RATE_LIMITING.md` | None (numbers differ from PDF §19.8 table — code is referee) |
| Required env: `REDIS_STATE_URL`, `REDIS_CACHE_URL`, `KAFKA_BROKER`, `TEMPORAL_ADDRESS`, `FIREBASE_PROJECT_ID` | ❌ — repo: single `REDIS_URL`; `KAFKA_BROKER` optional dev; no `TEMPORAL_ADDRESS`; no Firebase env used at runtime | `docs/ENV.md:12-44` | None (ENV.md is source of truth; PDF table is target) |
| `RATE_LIMIT_MAX` (default 200) | ✅ | `docs/ENV.md:34` | None |

## 11. Security (§15)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| TLS 1.3, cert pinning, GCP Secret Manager | ❌ local HTTP only | IMPLEMENTATION_STATUS.md | ❌ skipped (production) |
| Zod validation every endpoint | ✅ | `packages/utils/src/validate`; per-module `validators.ts` | None |
| Redis token bucket, CORS + Helmet | ✅ | `server.ts` | None |
| Webhook HMAC-SHA256 timingSafeEqual | ✅ | `packages/modules/payment/src/webhook-auth.ts` | None |
| 3-tier fraud (rules + ML + LLM) | ✅/🧪 — Tier-1 rules + Tier-2 ensemble + Tier-3 LLM advisory live; card velocity + LSTM ❌ | IMPLEMENTATION_STATUS.md (Fraud ML row); `packages/modules/risk-engine` | None |
| Column-level PII encryption | ❌ | `docs/SECURITY.md` | ❌ skipped (declared) |
| Prohibited patterns (float money, string HMAC compare, secrets in git) | ✅ enforced | ADR-005; `docs/SECURITY.md`; `packages/utils/error.ts` | None |

## 12. Performance / Scalability / Reliability (§16–18)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| p99 latency budgets per service | 🧪 — targets documented (`docs/PERFORMANCE_BUDGET.md`, `SLA_SLO.md`); assignment_delay_seconds + request histograms live | `server.ts` metrics | None |
| Load shedding, bulkhead pools, `@faltu/resilience` package | ❌ — resilience folded into `@faltu/utils` (logger/error); no bulkhead/priority-queue classes | `packages/utils/` | ❌ skipped (monolith; no per-service concurrency pools to shed) |
| Circuit breakers per service call | 🧪 — LLM circuit breaker live (ai-gateway); HTTP call chain is in-process | IMPLEMENTATION_STATUS.md (AI Phase A) | None |
| ETA fallback (static table → haversine ×1.3) | ✅ Valhalla ETA provider with haversine fail-open live | `packages/modules/eta`; `server.ts:1794-1796` | None |
| Search fallback to PG LIKE | ✅ PG default + Typesense optional | `packages/modules/catalog` | None |
| K8s autoscaling, HPA | ❌ | — | ❌ skipped (Stage 2) |

## 13. Observability (§19)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| Structured JSON logs (Pino), request correlation | ✅ + **X-Correlation-ID alias added** | `packages/utils/src/logger.ts`; `server.ts`; OBSERVABILITY.md | 🔧 see §2 |
| `/metrics` Prometheus | ✅ basic counters + histograms + stuck-order gauges; compose `monitoring` profile | `server.ts:583-601`; `docs/OBSERVABILITY.md` | None |
| OpenTelemetry / Jaeger / OpenSearch / PagerDuty | ❌ declared | IMPLEMENTATION_STATUS.md (HTTPS/alerting ❌) | ❌ skipped by policy |
| Alerting (SLA breach, error-rate spike) | 🧪 — prometheus alert rules in compose profile; no PagerDuty | `docs/OBSERVABILITY.md`; compose | None |

## 14. Error Handling / Validation / Testing (§20–22)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| Error envelope + machine codes | ✅ | `docs/ERROR_HANDLING.md` | 🔧 Added `CONFLICT` (409) + `RATE_LIMITED` (429) rows to ERROR_HANDLING.md mapping + matrix error table (were live in code, undocumented in the standard) |
| `RATE_LIMITED` 429 with Retry-After | ✅ | `server.ts:543-549` | None |
| Testing pyramid (unit 70 / integration 20 / contract 5 / e2e 5) | ✅ vitest colocated + `demo:e2e` + api-contract (PACT not used — see §9) | `docs/TESTING_STRATEGY.md`, `docs/TEST_CATALOG.md` | None |
| 80% line / 70% branch coverage gate | ✅ `pnpm test --coverage` in verify | `package.json:33` | None |

## 15. Coding Standards / Git / Deployment / Backup (§23–27)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| TypeScript strict, no `any`, no `console.log`, no direct `process.env` | ✅ enforced (eslint; config validated at bootstrap) | `docs/CONTRIBUTING.md`; `packages/utils/src/env.ts` | None |
| Conventional commits, PR gates | ✅ | `docs/CONTRIBUTING.md`, `docs/RELEASE_PROCESS.md` | None |
| Terraform / GKE / Cloud Run / canary rollout | ❌ docker compose local only | `docs/DEPLOYMENT_TOPOLOGY.md` | ❌ skipped (production) |
| Backup: pg_dump daily, WAL, RDB 60min, restore drills | 🧪 — documented plan (`docs/BACKUP_RESTORE.md`, `docs/DISASTER_RECOVERY.md`); no automated drills live | docs | None |

## 16. Troubleshooting / Limitations / Future (§28–30)

| PDF claim | Reality | Evidence | Action |
| --- | --- | --- | --- |
| Troubleshooting table (prisma generate, docker up, env) | ✅ `docs/RUNBOOK.md` + `docs/TROUBLESHOOTING.md` | docs | None |
| Known limitations (Firestore cost, single-city, no CQRS, weekly payout) | ✅ honestly mapped in IMPLEMENTATION_STATUS.md | docs | None |
| Future improvements (WS push replaces Firestore, multi-city, ML surge, AI assistant, MCP, robotics, private labels, retail media) | ✅ most already prototyped in repo (`packages/modules/{shopping-assistant,retail-media,private-labels,pickpath(robotics)}`); MCP gateway removed (zero consumers) | IMPLEMENTATION_STATUS.md | None |

---

## Filled in this pass

| # | Change | Files |
| --- | --- | --- |
| 1 | `X-Correlation-ID` canonical trace header (alias of `X-Request-Id`, both echoed) | `apps/backend/monolith/src/server.ts` · `docs/OBSERVABILITY.md` · `docs/API.md` |
| 2 | `GET /healthz` (liveness) + `GET /readyz` (readiness) probes; `/health` stays aggregate | `apps/backend/monolith/src/server.ts` · `docs/openapi.yml` · `docs/openapi.json` · `docs/API.md` · `docs/API_CONTRACT_MATRIX.md` · `apps/backend/monolith/src/server.integration.test.ts` |
| 3 | `POST /orders` idempotent via optional `Idempotency-Key` header (Redis `faltu:idem:orders:*`, 24h, SETNX race-safe, same-buyer guard) | `packages/modules/order/src/routes.ts` · `apps/backend/monolith/src/server.ts` · `docs/openapi.yml` + `docs/openapi.json` · `docs/API.md` · `docs/API_CONTRACT_MATRIX.md` · `packages/modules/order/src/order.test.ts` (+4 tests) · `docs/TEST_CATALOG.md` (regenerated) |
| 4 | Error standard: `CONFLICT` 409 + `RATE_LIMITED` 429 rows + domain-code note | `docs/ERROR_HANDLING.md` · `docs/API_CONTRACT_MATRIX.md` |

## Skipped deliberately

- **DLQ topics / dlq-replay cron, Temporal, ScyllaDB, Firestore fallback, multi-region, per-city partitioning, Avro registry, PgBouncer, K8s/Terraform, mTLS, OTel/Jaeger, PagerDuty, `/livez`** — declared ❌/🧪/Stage-2+ by policy (`docs/PROTOTYPES.md`, IMPLEMENTATION_STATUS.md). Not buildable gaps.
- **Per-service port extraction (:3002, :3004, …)** — PDF itself marks as extraction target; monolith is the edge by design (ADR-015).
- **`/livez` probe** — startup init in this monolith is synchronous and fast; no meaningful startup gate to expose.
- **Firebase Auth** — deferred by repo decision (AUTHENTICATION.md:84); JWT + passkey prototypes cover the local surface.
- **`Idempotency-Key` on other mutations** — only order create (highest-value retry surface); payment confirm + payout already have native idempotency.