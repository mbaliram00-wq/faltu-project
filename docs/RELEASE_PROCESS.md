# Release Process

**Last Updated:** 2026-11-23
**Status: Partial** — the intended PR verification process is documented, but current GitHub Actions runner allocation is blocked and private-repository branch protection is not enforceable on the current plan. Multi-environment promotion is Planned.

> **Related:** [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) · [CHANGELOG.md](./CHANGELOG.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [DATA_MIGRATION.md](./DATA_MIGRATION.md) · [API_VERSIONING.md](./API_VERSIONING.md)

---

## 1. Philosophy

Stage 1 source is maintained on **`master`** (the repository default branch as of 2026-11-15):

1. Open a focused PR targeting `master`.
2. Run `pnpm verify`, guarded PostgreSQL/Redis integration, migration-chain checks and Docker builds on the exact PR head.
3. Obtain code review and record the tested commit SHA and verification evidence.
4. Merge to `master` only after the checks above pass.
5. Build and deploy images manually through the approved operator process.

**Current exception — release blocked:** On 2026-11-15, GitHub Actions jobs are failing before runner allocation (`runner_id=0`, zero steps); no CI result establishes source correctness. The private repository's current GitHub plan also does not support the required ruleset/branch-protection feature. Until both blockers are resolved, do not interpret a failed zero-step run as a passed check or deploy a change whose exact-head verification is missing. Use the manual merge controls in §14; this is an interim process, not machine-enforced protection.

No separate release branch is required today. Tags are optional for human-readable milestones.

## 2. Version numbering

| Artifact | Scheme (Stage 1) |
| --- | --- |
| npm workspace packages | `0.1.0` private; not published to npm |
| Docker images | Monolith and WS gateway images build locally in CI; no repository `deploy.yml` or GHCR publish workflow currently exists |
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
3. Merge to master after the exact-head checks and review are verified
4. Build/tag monolith + ws-gateway images using the approved operator environment (there is no automated deploy workflow in this repository)
5. Apply reviewed DB migrations in target env (if any) BEFORE or as coordinated with app start
6. Roll / restart monolith then ws-gateway
7. Smoke: GET /health, GET /openapi.json, auth'd GET /orders
8. Update CHANGELOG if not done in PR
```

## 5. Hotfix procedure

1. Branch from the **deployed commit** (or `master` only if it matches production).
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

## 13. Historical production release gate audit (2026-10-22)

> **HISTORICAL; not an approval for current master.** The Razorpay activation table and `✅ Passed` labels below are dated October source/test assessments, not exact-current-head verification. New production checkout remains **COD-only**, YouPI is sandbox-only, and direct confirmation and legacy PSP callbacks are disabled. Use [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) and [the November 23 release gates](./audit/RELEASE_VERIFICATION_GATES_2026-11-23.md) for current policy; do not enable live money from these older rows.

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
| API error burn | 5xx ratio > 2% over 5m | `/metrics` `http_requests_total{status}` + error ring | SEV2 | [RUNBOOK](./RUNBOOK.md) First Response | ✅ `High5xxRate` (>5%) — metric verified |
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


## 14. Current private-repository release controls (2026-11-15)

### Verified platform state

- Repository default branch: `master`.
- `master.protected` is false; required status-check enforcement is off.
- The ruleset API returned HTTP 403 with GitHub's message that repository rulesets require GitHub Pro or a public repository. Keep Faltu private; do not make it public to obtain protection.
- CI and Mobile CI runs are failing before runner allocation. The 2026-11-15 PR #237 CI run [43689716832](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43689716832) had `runner_id=0` and zero steps for gate, integration, Docker and the required aggregate. PR #236 Mobile CI run [43690310548](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43690310548) had 18 applicable jobs with no assigned runner and zero steps.

### Interim manual merge gate

Until an eligible plan and functioning hosted runners are available:

1. Routine work must use a feature branch and PR targeting `master`; do not use direct pushes for routine changes.
2. Review the complete diff and changed-file ownership. Record the exact head SHA reviewed.
3. A person with a supported local environment must run `pnpm verify`, `pnpm check:migration-chains`, guarded PostgreSQL/Redis integration, and Docker builds as applicable against that exact SHA. Attach or summarize the commands, environment class and results in the PR. Never include secrets or production data.
4. Re-run the applicable checks whenever the PR head changes. A result for an earlier SHA is not evidence for a later SHA.
5. Require a second reviewer where available. For a solo-owner change, record that independent review was unavailable and keep high-risk payment, inventory, auth and migration changes unmerged until independent verification is arranged.
6. Do not merge or deploy when exact-head verification is missing. A zero-step Actions failure is a blocker, not a pass.
7. If an emergency direct owner push is unavoidable, record the incident, reason, exact SHA and tests, then open a follow-up PR immediately for review. This is an exception, not an alternate routine workflow.
8. Revisit this interim process only after the plan supports private-repository protection and CI produces real runner-backed successful checks. Then require the exact observed aggregate/check contexts; never guess check names.

This procedure reduces risk but does **not** technically prevent direct pushes, force pushes or unverified merges. It must not be described as equivalent to branch protection.


## 15. Remaining blocker execution — 2026-11-15

The current owner-side Actions runner-allocation recovery steps and the remaining P1 execution order are documented in [the remaining engineering operator runbook](audit/remaining-engineering-operator-runbook-2026-11-15.md). Follow that document before any release. In particular:

- Inspect repository Actions enablement, account billing/budgets and hosted-runner availability; current zero-step job metadata does not identify the root cause.
- Confirm exact-head gate, integration and applicable Mobile CI jobs execute on real runners before merging.
- Keep `add_items_after_checkout` disabled until #229 is complete; use the documented admin API read-back and require `killSwitch=true` in every target environment.
- Do not apply inventory repairs or publish a Bihar city from inferred/placeholder data.

This section does not authorize spend changes, production configuration changes, inventory adjustments or city activation.


## 16. Architecture review — 2026-11-16

The latest source-backed review is [Architecture review — 2026-11-16, fourth pass](audit/architecture-review-2026-11-16-fourth-pass.md) (reviewed `master` SHA `821450aee4172e3632481516a6185d3270388ef6`). It includes PRs #249–#251, the current zero-runner CI evidence, remaining rider/add-items/inventory/moderation/city/ETA issues and the release decision.

The review is not a release certification. No project tests executed in the latest master Actions runs. Keep the manual exact-SHA gate in §14; do not merge or deploy without real runner-backed checks.
