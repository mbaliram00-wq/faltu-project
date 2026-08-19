# Gap Analysis — ARCHITECTURE(1).md (2026-08-18 export) vs Repository

**Last Updated:** 2026-08-18
**Status: Implemented** — analysis complete; new gaps filled (docs-first, one small code seam).

> Source document: `/home/bali/Downloads/ARCHITECTURE(1).md` (2032 lines, 31 sections, AI-generated export dated 2026-08-18).
> This is a **newer export of the same document family as `docs/ARCHITECTURE.md`** (2026-07-24): same ToC, same sections,
> with edits (LIVE annotations, 13-core count, §10.4 Session Management, §11.11–11.12, shared-infra table rows, §22.3 gates).
> A previous session ran the same exercise against the PDF extract (~3168 lines) and filled 4 gaps —
> see [architecture-2-gap-analysis.md](./architecture-2-gap-analysis.md). Those are **already handled and not re-done here**.
> Referee: code + [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md) + [API.md](../API.md) + [openapi.yml](../openapi.yml).

## Legend

- ✅ = repo does what the MD claims (live)
- 🧪 = prototype / partial (gated `ENABLE_PROTOTYPES`, KV, heuristic)
- ❌ = absent; skipped by policy (Stage-2+ declared ❌ in IMPLEMENTATION_STATUS.md) or not worth building
- 🔧 = gap found and **filled in this pass** (new, not in architecture-2)

---

## 0. Previous pass (architecture-2) — already handled, confirmed in working tree

| # | Gap filled previously | Evidence (working tree) |
| --- | --- | --- |
| 1 | `X-Correlation-ID` middleware (accept + echo; `X-Request-Id` alias) | `apps/backend/monolith/src/server.ts:422-432` |
| 2 | `/healthz` (liveness) + `/readyz` (readiness) probes | `server.ts:622-664`; openapi.yml; API.md; matrix; integration test |
| 3 | Order-create `Idempotency-Key` header (Redis `faltu:idem:orders:*`, 24h, SETNX) | `packages/modules/order/src/routes.ts` `resolveIdempotentOrder`; server.ts wiring; +4 tests |
| 4 | Error codes `CONFLICT` 409 + `RATE_LIMITED` 429 documented | `docs/ERROR_HANDLING.md` §3; matrix error table |

## 1. NEW gaps found in the markdown export (vs PDF pass + code)

| MD claim (§) | Reality | Evidence | Action |
| --- | --- | --- | --- |
| §9.1/§12.1/§18.5: retries use `X-Idempotency-Key` header | Repo implemented canonical **`Idempotency-Key`** only (prev pass); MD consistently uses the `X-` prefix | `packages/modules/order/src/routes.ts:521` (pre-edit); openapi.yml `parameters` | 🔧 Added `X-Idempotency-Key` as legacy alias (same `??` fallback pattern as `X-Correlation-ID`/`X-Request-Id`); openapi description, API.md §11/§16, matrix row updated. Both names now accepted |
| §24.2/§28: `pnpm eco audit --enforce-delta` and `pnpm eco audit --baseline` are gates | **No `audit` subcommand exists** in `scripts/eco.js` (commands: dev/status/workspace/monorepo/health/logs/e2e/check:*) — yet CONTRIBUTING.md listed it as Step 2 + merge requirement #2, RUNBOOK.md as post-incident step | `scripts/eco.js` (full command table); `docs/CONTRIBUTING.md:287,350` (pre-edit); `docs/RUNBOOK.md:207` (pre-edit) | 🔧 Removed the dead command from CONTRIBUTING (pointed to real `pnpm check:monorepo` inside `pnpm verify`) + RUNBOOK post-incident step. Repo gate stays `pnpm verify` |
| §28: `pnpm seed:geohash` re-seeds Redis GeoHash for rider assignment | **No such script.** H3/geo index is populated at runtime from validated rider pings (`location.ping`) / config reload; RUNBOOK already honest: "no `seed:geohash` script" | `package.json` scripts; `docs/RUNBOOK.md:263` | None — repo doc already accurate; MD stale |
| §28: `pnpm eco status` verifies services | ✅ Exists (`node scripts/eco.js status` — workspace check + package list; `eco health` curls both /health) | `scripts/eco.js`; `docs/RUNBOOK.md:30,186,195` | None — claim verified true |
| §22.1/§22.3: `pnpm test:pact`, `pnpm test:e2e`, `pnpm test:coverage` CI gates | Repo: `pnpm test --coverage` (in `verify`), `demo:e2e`, `test:integration`, openapi-contract check. No PACT (`packages/api` removed), no k6/Gatling load suite | `package.json` scripts; TESTING_STRATEGY.md Status: Partial (aspirational table) | None — declared target; repo mechanism stronger for a monolith (see architecture-2 §9) |
| §12.1: cursor-based pagination `?cursor=&limit=50` | Repo uses **offset pagination** (`?limit=` + `?offset=`, cap 200 / offset 10000) | `packages/modules/order/src/routes.ts` `listFilter` (lines 39-40, 86-87, 139-153) | None — code is referee; offset is the honest live contract |
| §20.1: standard error codes include `IDEMPOTENCY_MISMATCH` 422, `DEPENDENCY_FAILURE` 502, `SERVICE_DEGRADED`/`UPSTREAM_DOWN` 503 | Repo envelope has 400/401/403/404/409/429/500 only (domain codes like `REFUND_FAILED` 409); the 422/502/503 codes exist in no code path | `packages/utils/src/error.ts`; `docs/ERROR_HANDLING.md` §3 | None — ERROR_HANDLING.md is the accurate standard; MD table is target design |
| §19.1: logs carry field `correlation_id` | Access log emits `requestId` (same UUID, documented in OBSERVABILITY.md); `correlation_id` naming is target | `apps/backend/monolith/src/server.ts:500-506`; `docs/OBSERVABILITY.md:35,49,111-115,173-177` | None — same value, repo field name wins |
| §5.2/§25.1: "13 Core Fulfilment services" (incl. Session Manager) | Repo ARCHITECTURE.md table already has 13 rows (Session Manager added) but headings said **12** ("25 total" in §5.1) — internal inconsistency vs its own table | `docs/ARCHITECTURE.md:328,340,1642` (pre-edit) | 🔧 Corrected counts: §5.1 "27 total (13+10+3+1)", §5.2 heading "13 services", §25.1 "13 Core Fulfilment" |
| §3.2/§3.4/§3.3/§6: Stage 1 has **three** mounted modules (order, payment, inventory); dispatch/notification/catalog "planned" | Repo mounts **11 live spine modules** (`/orders /payments /inventory /dispatch /notifications /catalog… /cart /config /returns /compliance /payouts`) + webhooks/moderation/images unconditionally; picker/user truly planned | `apps/backend/monolith/src/server.ts` mounts (lines 1172-2201); IMPLEMENTATION_STATUS.md ✅ Live table | 🔧 Fixed `docs/ARCHITECTURE.md` §1, §3.2 (prose + mermaid — also repaired broken `Gateway`/`Core_Order`/`Discovery`/`Ecosystem` node refs, added correct LIVE/planned annotations), §3.3, §3.4, §6 directory comment |
| §12.3: `/livez` startup probe | Skipped in prev pass: monolith startup init is synchronous/instant — no meaningful startup gate | architecture-2 report | None — deliberate skip, same reason |
| §3.6 DLQ strategy, §11.7-11.12 CDC/Avro/partitioning/retention, §16-18 budgets/breakers/load-shed, §19.8 backpressure, §24.5/§25/§26/§27 CI-deploy-DR-Backup, §10.4 sessions, §14.2 env split, §17 scaling | ❌/🧪 declared target (Redpanda dev-only, no Temporal/ScyllaDB/Typesense prod, single Redis `REDIS_URL`, no K8s/Terraform, no mTLS/OTel/PagerDuty) | IMPLEMENTATION_STATUS.md (all rows); ENV.md | None — deliberate skips by policy (architecture-2 §Skipped covers the full list; identical claims) |
| §5.7/§3.2 "8 apps", §6 package layout (`packages/{api,ui,resilience,event-bus,…}`) | Repo: 9 `*-web` Vite UIs + 9 `*-mobile` Expo shells + `buyer-app`/`delivery-app` shells; no `@faltu/api`/`@faltu/ui`/`@faltu/resilience` packages | `apps/`; `packages/`; CONTEXT.md §11 | None — repo layout is truth (architecture-2 §4/§5) |

## Filled in this pass

| # | Change | Files |
| --- | --- | --- |
| 1 | `X-Idempotency-Key` accepted as legacy alias of `Idempotency-Key` on `POST /orders` (matches MD §9.1/§12.1/§18.5 convention; same alias pattern as `X-Correlation-ID`/`X-Request-Id`) | `packages/modules/order/src/routes.ts` · `docs/openapi.yml` · `docs/API.md` (§11 headers + §16) · `docs/API_CONTRACT_MATRIX.md` |
| 2 | Removed dead `pnpm eco audit --enforce-delta` / `--baseline` gates from docs (no such eco.js subcommand; real gate = `pnpm check:monorepo` inside `pnpm verify`) | `docs/CONTRIBUTING.md` · `docs/RUNBOOK.md` |
| 3 | `docs/ARCHITECTURE.md` corrected to code truth: live spine = 11 modules (not 3); mermaid rebuilt with valid node refs + correct LIVE/planned annotations; counts fixed (27 services, 13 Core, §25.1 13) | `docs/ARCHITECTURE.md` |
| 4 | `API.md` §11 header table now documents `X-Correlation-ID` (canonical) + `X-Request-Id` (legacy alias) with echo behavior; §11 closing note no longer claims correlation/idempotency headers are entirely unsupported | `docs/API.md` |

## Skipped deliberately (declared ❌/🧪 by policy — not buildable gaps)

- **`/livez`** — startup init is synchronous and instant in the monolith (architecture-2 same decision).
- **DLQ topics/cron, Temporal, ScyllaDB, Debezium CDC, Avro registry, partitioning, retention jobs, Firestore fallback, OTel/Jaeger/OpenSearch/PagerDuty, mTLS, K8s/Terraform/canary, load-shedding/bulkheads, `/v1/*` + per-service ports, cursor pagination, error codes 422/502/503, `correlation_id` log field rename, `pnpm test:pact`/`test:e2e`/`seed:geohash`** — Stage-2+ targets or MD-invented commands; repo docs (ERROR_HANDLING.md, ENV.md, RUNBOOK.md, TESTING_STRATEGY.md Status: Partial, OBSERVABILITY.md) already state the accurate surface.
- **8-app vs 9+9 client surface, package layout** — repo layout is truth; ARCHITECTURE.md client table left as target design (CONTEXT.md §11 has the live naming).
