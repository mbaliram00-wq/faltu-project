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
| 8 | TLS/metrics/health probes liveness | `/healthz`, `/readyz` (PG+Redis dependency gate), `/metrics` behind a dedicated scrape credential **or** an admin session, Pino structured logs, stuck-order gauge | ✅ Passed (server side) | Owner | Prometheus + Alertmanager must run in the real environment — Gate 10 |
| 9 | Backup recovery | `docs/BACKUP_RESTORE.md` (Status: Partial) documents pg_dump/pg_restore procedures, a verification checklist and a quarterly game-day cadence; **no scheduled backup job** (no cron/systemd timer, no scheduled GitHub workflow), **no backup storage target** (no bucket/volume + encryption + retention policy), **no executed restore-test record** | ⛔ Blocked | Owner/Ops | Schedule the dump (timer/cron), define the storage target + retention, and run one restore drill into an isolated DB and paste the drill time (RTO) into BACKUP_RESTORE.md |
| 10 | Alerting: scrape → rules → delivery | **Scrape**: `infra/prometheus.yml` now uses `bearer_token_file` (secret in a protected file, never in the config API) and the monolith accepts that credential as a bearer (`metrics-auth.ts`, `METRICS_TOKEN`/`METRICS_TOKEN_FILE`) — verified: no token → 401, wrong token → 401, valid token → 200, target **UP** with samples. **Rules**: `infra/prometheus.rules.yml` (15 alerts + 2 recording rules) — the file was **invalid YAML** (unquoted `summary` with a colon, and the SLA group not nested under `rules:`) so Prometheus could not load it at all; both fixed, `promtool check rules` + `promtool test rules` pass. **Delivery**: `infra/alertmanager.yml` + compose service — Prometheus → Alertmanager verified (alerts received, `MonolithDown` active); Alertmanager has **no notification integration**, so nothing reaches a human | 🧪 Partial (pipeline live, delivery unarmed) | Owner | (a) add ONE integration to `infra/alertmanager.yml` (email/Slack/PagerDuty/webhook) with owner credentials; (b) run Prometheus+Alertmanager in the real environment with the token file provisioned; (c) fix the two rule gaps in the matrix below |
| 11 | Support readiness | Support app, partner/admin/picker apps live on Stage-1 spine; RUNBOOK INC playbooks INC-1..INC-6 | 🧪 Partial | Owner | On-call rota undefined (solo operation) |

### Alert matrix (conditions → source → severity → runbook)

Rules that already exist live in `infra/prometheus.rules.yml` (source of truth for Prometheus-side rules); the table below is the **coverage map** — it marks which rows have a machine rule today, which rule is broken, and which are log/ops-only until the owner wires a transport (Gate 10). Every rule's metric was checked against what the app actually exports (verified 2026-10-22). Owners default to the repo owner until a rota exists; every alert links a RUNBOOK play that carries remediation steps. No alert payload may carry secrets, payment tokens or personal data — id + counters only.

| Alert | Condition | Source | Severity | Play | Machine rule today |
|-------|-----------|--------|----------|------|-------------------|
| API error burn | 5xx ratio > 2% over 5m | `/metrics` `http_requests_total{status}` + error ring | SEV2 | [RUNBOOK](./RUNBOOK.md) First Response | ✅ `High5xxRate` (>5%) — metric verified |
| API latency | p95 > 1s for 15m | `/metrics` `http_request_duration_seconds_bucket` | SEV3 | RUNBOOK INC-2 | ✅ `HighLatency` — metric verified |
| API latency (p99) | p99 > 500ms for 10m | same histogram | SEV3 | RUNBOOK INC-2 | ✅ `HighP99Latency` — metric verified |
| Monolith down | `up{job="faltu-monolith"} == 0` for 1m | Prometheus | SEV1 | RUNBOOK First Response | ✅ `MonolithDown` — verified firing end-to-end |
| Payment verify/webhook failure | webhook 401/500 count > 0 in 15m | Pino `err` on `/payments/webhook` | SEV1 | RUNBOOK INC-1 | ❌ log-only (no counter exported) |
| Stuck orders | `orders_stuck_total > 0` for 15m | `/metrics` gauge (also ops-dashboard SLA) | SEV2 | RUNBOOK INC-2 | ✅ `StuckOrders` — metric verified |
| Assignment delay (p99) | p99 > 60s for 5m | `assignment_delay_seconds_bucket` | SEV1 | RUNBOOK INC-2 | ✅ `AssignmentDelayHigh` — metric verified |
| Refund verdict backlog | >100 MANUAL_REVIEW verdicts in 24h | `refund_verdicts_total{verdict}` | SEV2 | RUNBOOK INC-1 | ✅ `HighManualReviewQueue` — metric verified (not refund *failures*) |
| Error-budget burn | burn rate > 25% (1h) / budget < 50% | recording rules `slo:*` on `http_requests_total` | SEV2/SEV1 | RUNBOOK First Response | ✅ `HighBurnRate`, `ErrorBudgetDepleted` — verified via `promtool test rules` |
| Substitution rate | >20% of orders in 1h | `orders_substituted_total` / `orders_total` | SEV3 | RUNBOOK First Response | ⚠️ `HighSubstitutionRate` — **unreliable**: `orders_total` is only incremented on the cart-checkout path, so the denominator undercounts and the rule over-fires |
| Returns backlog | `returns_stuck_total > 0` for 15m | `/metrics` | SEV2 | RUNBOOK First Response | ⚠️ `ReturnsBacklog` — **dead rule**: no producer exports `returns_stuck_total` |
| Returns rate | returns > 20% of delivered | `returns_created_total` / `orders_delivered_total` | SEV3 | RUNBOOK First Response | ✅ `HighReturnRate` — metrics verified |
| WS broadcast lag | p99 > 5s / avg > 1s | `ws_broadcast_duration_seconds_*` (notifier timing, monolith registry) | SEV2 | RUNBOOK INC-3 | ✅ `WSBroadcastLag`, `WsBroadcastLag` — metric verified |
| Welfare accrual stall | no accrual in 2h | `welfare_accruals_total` | SEV3 | RUNBOOK First Response | ✅ `WelfareAccrualStall` — metric verified |
| Inventory reservation failure | reservation-fail counter (inventory module) | Pino warn | SEV2 | RUNBOOK First Response | ❌ log-only |
| WS gateway outage | gateway unreachable | ws-gateway healthz (no /metrics endpoint exists) | SEV2 | RUNBOOK INC-3 | ❌ log-only |
| Push delivery failure | `fcm 401`/`unregistered_token` rates rising (provider `onError`) | Pino via notifier `onError` | SEV3 | — (add play if becomes incident) | ❌ log-only |
| DB availability/exhaustion | `/readyz` flips; PG connection count near limit | readyz + PG metrics | SEV1 | RUNBOOK INC-6 | ❌ log-only |

### Monitoring pipeline: how to run and verify it

```bash
# 1) provision the scrape credential (once per environment) — never in git
mkdir -p infra/secrets
openssl rand -hex 32 > infra/secrets/metrics-token
chmod 0640 infra/secrets/metrics-token
# the Prometheus container runs as uid 65534 (nobody) — grant it read access:
setfacl -m g:65534:r-- infra/secrets/metrics-token

# 2) config + rule checks (no running stack needed)
docker run --rm --entrypoint promtool -v "$PWD/infra:/etc/prometheus:ro" \
  prom/prometheus:v3.1.0 check config /etc/prometheus/prometheus.yml
docker run --rm --entrypoint promtool -v "$PWD/infra:/etc/prometheus:ro" \
  prom/prometheus:v3.1.0 check rules /etc/prometheus/prometheus.rules.yml
docker run --rm --entrypoint promtool -v "$PWD/infra:/etc/prometheus:ro" \
  prom/prometheus:v3.1.0 test rules /etc/prometheus/prometheus.rules.test.yml

# 3) run the stack (Prometheus :9090, Alertmanager :9093)
docker compose --profile monitoring up -d alertmanager prometheus

# 4) verify the pipeline
curl -s localhost:9090/api/v1/targets | jq '.data.activeTargets[] | {job: .labels.job, health, lastError}'
curl -s localhost:9090/api/v1/rules     | jq '.data.groups[].rules[] | {name, health}'
curl -s localhost:9093/api/v2/alerts    | jq '.[] | {alert: .labels.alertname, state: .status.state}'
```

**Failure modes (expected, not silent):** no token file → Prometheus logs "unable to read authorization credentials" and the target stays DOWN (never open); wrong token → 401 on `/metrics`; missing `infra/secrets/` → the scrape fails loudly, the API stays protected.

> Rule hygiene (multi-env promotion or any change to this table): update this section **and** `infra/prometheus.rules.yml` when a row moves from ❌/🧪/⚠️ to ✅. The table is the gate of record.
