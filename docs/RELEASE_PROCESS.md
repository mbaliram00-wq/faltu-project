# Release Process

**Last Updated:** 2026-07-25
**Status: Implemented (Stage 1 process)** — matches current GitHub Actions; multi-env promotion is Planned.

> **Related:** [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) · [CHANGELOG.md](./CHANGELOG.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [DATA_MIGRATION.md](./DATA_MIGRATION.md) · [API_VERSIONING.md](./API_VERSIONING.md)

---

## 1. Philosophy

Stage 1 ships from **`main`**:

1. PR → CI quality gates green
2. Merge to `main`
3. Deploy workflow builds and pushes Docker images to GHCR
4. Operators pull/restart services (orchestration outside this repo may vary)

No separate release branch is required today. Tags are optional for human-readable milestones.

## 2. Version numbering

| Artifact | Scheme (Stage 1) |
| --- | --- |
| npm workspace packages | `0.1.0` private; not published to npm |
| Docker images | `ghcr.io/<org/repo>/monolith:latest` and `ws-gateway:latest` (see deploy.yml) |
| API | Unversioned paths (`/orders`); date-based versioning is **Planned** ([API_VERSIONING.md](./API_VERSIONING.md)) |
| CHANGELOG | Keep user-facing notes in [CHANGELOG.md](./CHANGELOG.md) |

**Recommendation for production hardening:** tag images with `git SHA` and `vMAJOR.MINOR.PATCH` in addition to `latest`.

## 3. Pre-release checklist

- [ ] `pnpm verify` locally (or rely on CI): typecheck, test, lint, build, `check:api-contract`, `check:docs`
- [ ] Prisma migrations reviewed ([DATA_MIGRATION.md](./DATA_MIGRATION.md)) — expand/contract if needed
- [ ] API/OpenAPI/matrix still in sync if routes changed
- [ ] [CHANGELOG.md](./CHANGELOG.md) entry for breaking or user-visible changes
- [ ] Feature flags / env changes documented in PR and [ENV.md](./ENV.md)
- [ ] No secrets in diff

## 4. Standard release procedure

```text
1. Open PR → CI gate + integration jobs pass
2. Code review + required checks
3. Merge to main
4. Confirm Deploy workflow succeeds (monolith + ws-gateway images)
5. Apply DB migrations in target env (if any) BEFORE or as coordinated with app start
6. Roll / restart monolith then ws-gateway
7. Smoke: GET /health, GET /openapi.json, auth'd GET /orders
8. Update CHANGELOG if not done in PR
```

## 5. Hotfix procedure

1. Branch from the **deployed commit** (or `main` if it matches production).
2. Minimal fix + tests.
3. Fast-track review; same CI gates.
4. Merge → deploy images.
5. Post-incident note if production was SEV-1/2.

Do **not** skip `check:api-contract` for API hotfixes.

## 6. Rollback

| Situation | Action |
| --- | --- |
| Bad app code, DB compatible | Redeploy previous image tag / previous SHA |
| Bad migration | Follow [DATA_MIGRATION.md](./DATA_MIGRATION.md) rollback; do not blindly `migrate reset` in prod |
| Bad config | Revert env; restart process |

Record rollback in the incident timeline ([INCIDENT_MANAGEMENT.md](./INCIDENT_MANAGEMENT.md)).

## 7. Release notes template

```markdown
## YYYY-MM-DD

### Added
-

### Changed
-

### Fixed
-

### Migrations
- [ ] none / [ ] describe

### Deploy notes
-
```

## 8. Feature flags

Stage 1 has no runtime flag service. Coordinate risky behavior with env vars and document in the PR. Planned system: [FEATURE_FLAGS.md](./FEATURE_FLAGS.md).

## 9. Database coupling

Rules:

1. **Expand** schema first (additive columns/tables).
2. Deploy code that writes both old and new if needed.
3. **Contract** (drop columns) only after code no longer reads them.
4. Never require a backward-incompatible migrate and app deploy in the wrong order.

Details: [DATA_MIGRATION.md](./DATA_MIGRATION.md).

## 10. Communication

| Audience | When |
| --- | --- |
| Engineering channel | Every production deploy |
| Support / product | User-visible or payment-related changes |
| On-call | Before risky deploys and after incidents |

## 11. Post-release verification

```bash
curl -sS "$API_URL/health"
curl -sS "$API_URL/openapi.json" | head -c 200
# Authenticated smoke (token from secure store):
curl -sS -H "Authorization: Bearer $TOKEN" "$API_URL/orders"
```

Watch logs for 15–30 minutes after deploy ([OBSERVABILITY.md](./OBSERVABILITY.md)).

## 12. References

- [.github/workflows/ci.yml](../.github/workflows/ci.yml)
- [DEPLOYMENT_TOPOLOGY.md](./DEPLOYMENT_TOPOLOGY.md)
- [ON_CALL.md](./ON_CALL.md)

## 13. Production release gate audit (2026-10-22)

Code-level audit against the current tree. "Owner" = the person who must act; all credential-dependent gates stop until the owner supplies keys or explicit go-ahead. Nothing here deploys or switches live payments automatically — activation only follows owner authorization.

| # | Gate | Evidence (repo) | Status | Owner | Next action |
|---|------|-----------------|--------|-------|-------------|
| 1 | Security review of payment surface | Webhook: HMAC-SHA256 over **raw body**, constant-time compare, dedicated `RAZORPAY_WEBHOOK_SECRET` ≠ shared secret (`payment/webhook-auth.ts`, `razorpay.ts:verifyWebhookSignature`); client confirm auto-disabled once Razorpay is configured (`server.ts`: `disableClientConfirm: !!razorpayProvider`); mock-PSP refusal in production (`psp-env.ts:assertLivePspInProduction`); Key Secret server-only, never `EXPO_PUBLIC_` | ✅ Passed | — | None |
| 2 | Staging E2E | `pnpm demo:e2e` lifecycle smoke + `e2e-mobile.yml` (loan-ish app E2E) + integration suite (PG/Redis) | 🧪 Partial | Owner | Staging env does not exist yet — see Gate 3 |
| 3 | Staging/production environments defined & deployable | `DEPLOYMENT_TOPOLOGY.md` defines staging/canary/prod; **`.github/workflows/deploy.yml` referenced by this doc does not exist** (only `ci.yml`, `e2e-mobile.yml`) — images build locally/Dockerfile, no GHCR publish workflow | ⛔ Blocked | Owner/DevOps | Create deploy workflow (build + push GHCR) or delete the reference; pick actual hosting (GKE topology doc is design, not reality) |
| 4 | Domain, DNS, TLS | No domain/DNS/cert config in repo; TLS termination is the deploy platform's job (ingress/LB) | ⛔ Blocked | Owner | Owner supplies domain + provider; then configure cert + HTTPS redirect + HSTS at that provider. Nothing to invent here |
| 5 | Payment reconciliation & edge states | Late-payment refund for cancelled orders (`system:late-payment` actor, F3-safe: money back, order not advanced); stale-event guard (webhook confirms don't advance a paid order twice); refund-engine with `refund-advice` endpoint; webhook `payment.failed` → FAILED + inventory release | ✅ Passed (code) | — | Live-mode fire drill once real keys exist (Gate 6) |
| 6 | Live Razorpay activation | Test mode = built-in mock PSP, fully exercised by unit tests; live mode refuses to boot without `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` | ⛔ Blocked | Owner | Owner supplies test/live keys + explicit approval to flip. Never auto |
| 7 | DB migration + rollback readiness | Expand-only migration history; `DATA_MIGRATION.md` procedure; `RUNBOOK.md` §Rollback (service + Prisma) | ✅ Passed | — | Prod DB backup cron does not exist — see Gate 9 |
| 8 | TLS/metrics/health probes liveness | `/healthz`, `/readyz` (PG+Redis dependency gate), `/metrics` behind `x-metrics-token` **or** admin auth, Pino structured logs, stuck-order gauge | ✅ Passed (server side) | Owner | Scrape auth gap — Gate 10 |
| 9 | Backup recovery | `pg_dump` documented in audit docs; no automated prod backup job | ⛔ Blocked | Owner/Ops | Schedule managed-backup or pg_dump cron once prod DB exists |
| 10 | Alerting transport + scrape auth | **Rules exist**: `infra/prometheus.rules.yml` (8 rules: MonolithDown, High5xxRate, HighSubstitutionRate, StuckOrders, HighReturnRate, HighManualReviewQueue, ReturnsBacklog, HighLatency) + Prometheus service in `docker-compose.yml`; **but** `infra/prometheus.yml` scrapes `/metrics` with no auth header while the route demands `x-metrics-token` or admin auth → observed `401` → `up{job="faltu-monolith"}=0` and no series for every rule; and `infra/prometheus.yml` has no `alerting:` block → no Alertmanager, no delivery channel | ⛔ Blocked (two defects) | Owner/DevOps | (a) scrape auth: expose the metrics port only to the Prometheus network and give Prometheus a usable credential (`x-metrics-token` via a sidecar/reverse proxy, or an admin-scoped scrape) — do NOT open `/metrics` publicly; (b) add an `alerting:` block + Alertmanager (or route to the pager) and set `METRICS_TOKEN` in the deploy env |
| 11 | Support readiness | Support app, partner/admin/picker apps live on Stage-1 spine; RUNBOOK INC playbooks INC-1..INC-6 | 🧪 Partial | Owner | On-call rota undefined (solo operation) |

### Alert matrix (conditions → source → severity → runbook)

Rules that already exist live in `infra/prometheus.rules.yml` (source of truth for Prometheus-side rules); the table below is the **coverage map** — it marks which rows have a machine rule today and which are log/ops-only until the owner wires a transport (Gate 10). Owners default to the repo owner until a rota exists; every alert links a RUNBOOK play that carries remediation steps. No alert payload may carry secrets, payment tokens or personal data — id + counters only.

| Alert | Condition | Source | Severity | Play | Machine rule today |
|-------|-----------|--------|----------|------|-------------------|
| API error burn | 5xx ratio > 2% over 5m | `/metrics` `http_request_duration_seconds` + error ring | SEV2 | [RUNBOOK](./RUNBOOK.md) First Response | ✅ `High5xxRate` (>5%) |
| API latency | p95 > 1s for 15m | `/metrics` request duration histogram | SEV3 | RUNBOOK INC-2 | ✅ `HighLatency` |
| Monolith down | `up{job="faltu-monolith"} == 0` for 1m | Prometheus | SEV1 | RUNBOOK First Response | ✅ `MonolithDown` |
| Payment verify/webhook failure | webhook 401/500 count > 0 in 15m | Pino `err` on `/payments/webhook` | SEV1 | RUNBOOK INC-1 | ❌ log-only (no counter yet) |
| Stuck orders | `orders_stuck` gauge > 0 for 30m | `/metrics` gauge (also ops-dashboard SLA) | SEV2 | RUNBOOK INC-2 | ✅ `StuckOrders` |
| Refund failure | log `refund` escalation (`service.ts` "escalate to ops" path) | Pino error log | SEV1 | RUNBOOK INC-1 | 🧪 partial — `HighManualReviewQueue` covers review backlog, not refund failures |
| Returns backlog | `returns_stuck_total > 0` for 15m | `/metrics` | SEV2 | RUNBOOK First Response | ✅ `ReturnsBacklog` |
| Inventory reservation failure | reservation-fail counter (inventory module) | Pino warn | SEV2 | RUNBOOK First Response | ❌ log-only |
| WS outage | gateway unreachable, or reconnect-storm counter spike | ws-gateway healthz | SEV2 | RUNBOOK INC-3 | ❌ log-only |
| Push delivery failure | `fcm 401`/`unregistered_token` rates rising (provider `onError`) | Pino via notifier `onError` | SEV3 | — (add play if becomes incident) | ❌ log-only |
| DB availability/exhaustion | `/readyz` flips; PG connection count near limit | readyz + PG metrics | SEV1 | RUNBOOK INC-6 | ❌ log-only |

> Rule hygiene (multi-env promotion or any change to this table): update this section **and** `infra/prometheus.rules.yml` when a row moves from ❌/🧪 to ✅. The table is the gate of record.
