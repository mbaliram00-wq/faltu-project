# Historical release-gate evidence — 2026-10-22 (later amendments included)

**Status: Historical** — retained for provenance only. This material is **not** the current runbook, provider approval, active infrastructure configuration or certification of tests on the present PR head.
**Archive date:** 2026-11-23. **Extracted from:** `docs/RELEASE_PROCESS.md` as it appeared on PR #340. This block combines the original October gate table with later monitoring and backup commentary; it must not be attributed entirely to tests run on October 22.

> **Do not execute the legacy PSP activation, direct confirmation or payout instructions below.** The active monolith disables direct payment confirmation and the retired webhook; production online checkout is disabled. Current policy: [payment architecture](../PAYMENT_ARCHITECTURE.md), [release gates](../audit/RELEASE_VERIFICATION_GATES_2026-11-23.md) and [release process](../RELEASE_PROCESS.md).

---

## 13. Historical production release gate audit (2026-10-22)

> **HISTORICAL; not an approval for current master.** The Razorpay activation table and `✅ Passed` labels below are dated October source/test assessments, not exact-current-head verification. New production checkout remains **COD-only**, YouPI is sandbox-only, and direct confirmation and legacy PSP callbacks are disabled. Use [PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) and [the November 23 release gates](../audit/RELEASE_VERIFICATION_GATES_2026-11-23.md) for current policy; do not enable live money from these older rows.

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
| 9 | Backup recovery | `docs/BACKUP_RESTORE.md` §10–11: fail-closed PostgreSQL tooling and a dev DB restore drill exist; `backup-postgres.sh` now optionally archives regular `UPLOAD_DIR` files and local Compose mounts a shared development volume. This does **not** solve production evidence recovery: Redis `faltu:img:{id}` metadata is not in the archive, and no production shared volume/object store, authorised off-host destination, scheduler, named owner, approved encryption/IAM, retention rule or production drill exists. The development RTO of 1 s is not a production RTO. | ⛔ Blocked (tooling ✅, operations ⛔) | Owner/Ops | Provision the bucket + secret-store credentials, wire `BACKUP_UPLOAD_CMD`, trigger the job from the platform scheduler, then paste a production drill record (RTO + row counts) into BACKUP_RESTORE.md §11 |
| 10 | Alerting: scrape → rules → delivery | **Scrape**: `bearer_token_file` + monolith bearer translation (no token 401, wrong token 401, valid 200, target UP). **Rules**: 22 rules, `promtool check rules` + `promtool test rules` green; dead rules fixed at their source; 5 new failure signals added. **Delivery**: channel set owner-approved (PagerDuty for critical + Slack for all severities). `infra/alertmanager.production.yml` is the armed template — file-backed credentials (`routing_key_file`, `api_url_file`), severity routing, grouping by alertname+severity, 1 h repeat for critical, `send_resolved: true`, critical-silences-warning inhibit rule. **Verified locally**: severity routing (critical → both receivers), dedup (no duplicate for a repeated alert), resolution notifications to both receivers, retry (failed attempt → later success once the endpoint returned), payload hygiene (bounded labels only; no tokens/PII). **Not yet live**: the owner must provision the two credential files and set `ALERTMANAGER_CONFIG` | 🧪 Partial (template + local proof; unarmed in production) | Owner | Drop `infra/secrets/alertmanager/pagerduty_routing_key` and `slack_webhook_url` (mode 0640, group 65534), set `ALERTMANAGER_CONFIG=/etc/alertmanager/alertmanager.production.yml`, restart Alertmanager, and confirm the first real critical page lands |
| 11 | Support readiness | Support app, partner/admin/picker apps live on Stage-1 spine; RUNBOOK INC playbooks INC-1..INC-6 | 🧪 Partial | Owner | On-call rota undefined (solo operation) |

### Alert matrix (conditions → source → severity → runbook)

Rules that already exist live in `infra/prometheus.rules.yml` (source of truth for Prometheus-side rules); the table below is the **coverage map** — it marks which rows have a machine rule today, which rule is broken, and which are log/ops-only until the owner wires a transport (Gate 10). Every rule's metric was checked against what the app actually exports (verified 2026-10-22). Owners default to the repo owner until a rota exists; every alert links a RUNBOOK play that carries remediation steps. No alert payload may carry secrets, payment tokens or personal data — id + counters only.

| Alert | Condition | Source | Severity | Play | Machine rule today |
|-------|-----------|--------|----------|------|-------------------|
| API error burn | 5xx ratio > 2% over 5m | `/metrics` `http_requests_total{status}` + error ring | SEV2 | [RUNBOOK](../RUNBOOK.md) First Response | ✅ `High5xxRate` (>5%) — metric verified |
| API latency | p95 > 1s for 15m | `/metrics` `http_request_duration_seconds_bucket` | SEV3 | RUNBOOK INC-2 | ✅ `HighLatency` — metric verified |
| API latency (p99) | p99 > 500ms for 10m | same histogram | SEV3 | RUNBOOK INC-2 | ✅ `HighP99Latency` — metric verified |
| Monolith down | `up{job="faltu-monolith"} == 0` for 1m | Prometheus | SEV1 | RUNBOOK First Response | ✅ `MonolithDown` — verified firing end-to-end |
| Payment verify/webhook failure | PSP webhook answered non-2xx | `payment_webhook_failures_total{outcome}` | SEV1 | RUNBOOK INC-1 | ✅ `PaymentWebhookFailures` — counter produced at the webhook mount |
| Stuck orders | `orders_stuck_total > 0` for 15m | `/metrics` gauge (also ops-dashboard SLA) | SEV2 | RUNBOOK INC-2 | ✅ `StuckOrders` — metric verified |
| Assignment delay (p99) | p99 > 60s for 5m | `assignment_delay_seconds_bucket` | SEV1 | RUNBOOK INC-2 | ✅ `AssignmentDelayHigh` — metric verified |
| Refund processing failure | PSP refund rejected / stuck pending | `refund_failures_total{reason}` | SEV1 | RUNBOOK INC-1 | ✅ `RefundFailures` — counted from the REFUND_FAILED / REFUND_ESCALATED error codes |
| Refund verdict backlog | >100 MANUAL_REVIEW verdicts in 24h | `refund_verdicts_total{verdict}` | SEV2 | RUNBOOK INC-1 | ✅ `HighManualReviewQueue` — metric verified (not refund *failures*) |
| Error-budget burn | burn rate > 25% (1h) / budget < 50% | recording rules `slo:*` on `http_requests_total` | SEV2/SEV1 | RUNBOOK First Response | ✅ `HighBurnRate`, `ErrorBudgetDepleted` — verified via `promtool test rules` |
| Substitution rate | >20% of grocery orders in 1h | `grocery_orders_substituted` / `grocery_orders_created` (DB-derived window gauges) | SEV3 | RUNBOOK First Response | ✅ `HighSubstitutionRate` — denominator now counts every creation path exactly once |
| Returns backlog | `returns_stuck_total > 0` for 15m | returns module gauge (PENDING past 2h) | SEV2 | RUNBOOK First Response | ✅ `ReturnsBacklog` — metric produced by the returns module at scrape time |
| Returns rate | returns > 20% of delivered | `returns_created_total` / `orders_delivered_total` | SEV3 | RUNBOOK First Response | ✅ `HighReturnRate` — metrics verified |
| WS broadcast lag | p99 > 5s / avg > 1s | `ws_broadcast_duration_seconds_*` (notifier timing, monolith registry) | SEV2 | RUNBOOK INC-3 | ✅ `WSBroadcastLag`, `WsBroadcastLag` — metric verified |
| Welfare accrual stall | no accrual in 2h | `welfare_accruals_total` | SEV3 | RUNBOOK First Response | ✅ `WelfareAccrualStall` — metric verified |
| Inventory reservation failure | >5 reservation failures in 15m | `inventory_reservation_failures_total{reason}` | SEV2 | RUNBOOK First Response | ✅ `InventoryReservationFailures` — counted at the stock-reserve seam |
| Illegal order transitions | >5 rejected transitions in 15m | `order_transition_failures_total{from,to}` | SEV2 | RUNBOOK INC-2 | ✅ `OrderTransitionFailures` — emitted by the order state machine |
| Database unavailable | `db_up == 0` for 2m | scrape-time `SELECT 1` | SEV1 | RUNBOOK INC-6 | ✅ `DatabaseDown` — gauge produced on every scrape |
| WS gateway outage | gateway unreachable | ws-gateway healthz (no /metrics endpoint exists) | SEV2 | RUNBOOK INC-3 | ❌ log-only |
| Push delivery failure | `fcm 401`/`unregistered_token` rates rising (provider `onError`) | Pino via notifier `onError` | SEV3 | — (add play if becomes incident) | ❌ log-only |
| DB connection exhaustion | PG pool near limit | (no pool gauge exported) | SEV1 | RUNBOOK INC-6 | ❌ log-only (availability is covered by `DatabaseDown`) |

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

### Alert delivery (armed template + activation)

`infra/alertmanager.yml` is the **active but unarmed** config: alerts are received, nothing is sent. `infra/alertmanager.production.yml` is the **armed** template (owner-approved channels: PagerDuty for critical, Slack for all severities) — file-backed credentials, severity routing, grouping by `alertname`+`severity`, `repeat_interval` 1 h for critical / 12 h otherwise, `send_resolved: true`, and an inhibit rule that silences a warning while the matching critical alert fires.

```bash
# 1) provision the two credentials as protected files (never in git)
mkdir -p infra/secrets/alertmanager
install -m 0640 /dev/null infra/secrets/alertmanager/pagerduty_routing_key
install -m 0640 /dev/null infra/secrets/alertmanager/slack_webhook_url
setfacl -m g:65534:r-- infra/secrets/alertmanager/*   # container runs as nobody
printf %s '<pagerduty-routing-key>' > infra/secrets/alertmanager/pagerduty_routing_key
printf %s '<slack-incoming-webhook-url>' > infra/secrets/alertmanager/slack_webhook_url

# 2) arm the service and restart
ALERTMANAGER_CONFIG=/etc/alertmanager/alertmanager.production.yml \
  docker compose --profile monitoring up -d alertmanager

# 3) confirm it is armed and the credentials loaded
curl -s localhost:9093/api/v2/status | jq '.config.receivers[].name'
docker logs $(docker compose ps -q alertmanager) | grep -i "loading configuration"
```

**Secrets never live in the config:** PagerDuty reads `routing_key_file`, Slack reads `api_url_file` — both under `/run/secrets/alertmanager/` (mounted from the gitignored `infra/secrets/alertmanager/`). The values are therefore absent from the config file, the container environment and the Alertmanager API.

**What the notification contains:** alert name, severity, the summary annotation and the bounded label set (status names, `outcome`/`reason` enums, `from`/`to` status pairs). No order ids, customer data, payment references or tokens — verified by inspecting delivered payloads and by grepping the served/queried payloads for the scrape token (0 matches).

> Rule hygiene (multi-env promotion or any change to this table): update this section **and** `infra/prometheus.rules.yml` when a row moves from ❌/🧪/⚠️ to ✅. The table is the gate of record.
