# Service Level Objectives (SLO) & SLAs

**Last Updated:** 2026-07-24
**Status: Planned** (product targets)

> Numbers in this document are **product/engineering targets**, not measured production SLOs for Stage 1. Use them for
> design and capacity planning. Stage 1 runtime surface: [API.md](./API.md).

At WerOne, **Time is the Product**. The 10-minute delivery promise drives technical targets across the stack.

## The 10-Minute Breakdown

### SLA Phase Diagram

```mermaid
flowchart LR
    A["Order Confirmed<br/>< 10s p99"] --> B["Store Accepted<br/>< 90s p99"]
    B --> C["Picked & Packed<br/>< 180s p99"]
    A --> D["Rider Assigned<br/>< 60s p99"]
    D --> E["First Mile<br/>< 180s p99"]
    C & E --> F{"Max(Prep, First Mile)"}
    F --> G["Last Mile<br/>< 300s p99"]
    G --> H["Delivered<br/>< 600s p95 ✓"]

    style H fill:#90EE90
```

| Phase                        | Target Duration      | Enforcing Service     | Business Impact if Missed      |
| ---------------------------- | -------------------- | --------------------- | ------------------------------ |
| **Order Confirmation** (p99) | < 10 s               | Payment Service       | Order never starts             |
| **Store Acceptance** (p99)   | < 90 s               | Order Service         | Escalated to support dashboard |
| **Picking & Packing** (p99)  | < 180 s              | Picker Service        | Rider waits at store           |
| **Rider Assignment** (p99)   | < 60 s               | Dispatch Engine       | No rider, order stalls         |
| **Last Mile Delivery** (p99) | < 300 s              | Logistics / Rider App | Buyer receives late            |
| **Total Cycle (p95)**        | **< 600 s (10 min)** | Ecosystem Gate        | Brand promise broken           |

> **Note:** Picking runs in parallel with Assignment + First Mile per the
> [Delivery Time Equation](ARCHITECTURE.md#the-delivery-time-equation). The critical path is
> `Max(Assignment + First Mile, Prep Time) + Last Mile`, not the sum of all phases.

## Technical Performance Targets (p99)

### API Latency

- **Hot Path (Checkout/Order)**: < 200ms
- **Discovery (Search/Catalog)**: < 150ms
- **Notifications (Push/SMS)**: < 1s

### Data Consistency

- **Firestore Update Latency**: < 500ms
- **PostgreSQL Write Latency**: < 50ms
- **Inventory Sync Lag**: < 2s

### Mobile App Performance

- **Cold Start**: < 2.0s
- **Screen Transition**: < 300ms
- **Image Load Time**: < 1.0s (on 4G)

## Reliability Targets (The "Nine" Targets)

- **Ecosystem Availability**: 99.9% (approx. 43m downtime/month)
- **Payment Success Rate**: > 98% (Excluding user-cancelled transactions)
- **Dispatch Match Accuracy**: > 99% (Rider arrives at Partner in < 3 min)
- **Order Failure Rate**: < 0.5% (Technically failed transitions)

## Per-Service SLOs

Every core fulfilment service has dedicated latency and error-rate targets. Discovery and supporting services have relaxed targets.

| Service | p99 Latency | Error Rate | Saturation Metric | Notes |
|---|---|---|---|---|
| **Order** | < 200ms | < 0.1% | DB connection pool % | — |
| **Payment** | < 500ms | < 0.5% | PSP circuit breaker state | Includes PSP round-trip |
| **Catalog** | < 100ms | < 0.5% | Cache hit rate | Read-heavy |
| **Inventory** | < 50ms (Redis) / < 200ms (PG) | < 0.1% | Redis memory usage | Hot path via Redis |
| **Dispatch** | < 200ms | < 0.5% | Matching queue depth | — |
| **Picker** | < 200ms | < 0.5% | Active pickers per zone | — |
| **Logistics** | < 100ms (ETA) / < 200ms (route) | < 0.5% | ScyllaDB read latency | — |
| **Search** | < 20ms (Typesense) | < 0.5% | Typesense index health | — |
| **Notification** | < 1s | < 1% | Redpanda consumer lag | Best-effort delivery |
| **Payout** | < 2s | < 0.1% | Settlement batch queue | Weekly batch |
| **Fraud Detection** | < 500ms | < 1% | Feature store latency | — |
| **Content Moderation** | < 2s | < 1% | Moderation queue depth | Async processing |

## Async Processing SLIs

| Metric | Target | Measurement | Source |
|---|---|---|---|
| **Redpanda consumer lag** | < 5s p99 | Max lag across all consumer groups | Prometheus `kafka_consumer_lag` |
| **Temporal workflow duration** | < 30s p99 per saga | Workflow execution time | Temporal metrics |
| **CDC lag (Debezium → Redpanda)** | < 2s p99 | End-to-end from PG commit to Redpanda produce | Prometheus Debezium metrics |
| **Webhook processing delay** | < 5s p99 | Ingress → ProcessedWebhook insert time | Application metrics |

## Error Budget Policy

### Budget Calculation

| SLO                    | Target | Monthly Budget              | Budget Period   |
| ---------------------- | ------ | --------------------------- | --------------- |
| Ecosystem Availability | 99.9%  | 43m 12s downtime            | Rolling 30 days |
| Payment Success Rate   | > 98%  | 2% of transactions may fail | Rolling 30 days |
| Order Failure Rate     | < 0.5% | 0.5% of orders may fail     | Rolling 30 days |
| p95 Delivery Cycle     | < 600s | 5% of orders may exceed     | Rolling 7 days  |

### Burn Rate & Alerts

```mermaid
flowchart LR
    subgraph Budget["Monthly Error Budget = 43m 12s"]
        SB[Slow Burn<br/>< 25%] -->|Monitor| N1[No action]
        MB[Moderate Burn<br/>25-50%] -->|Review| N2[Incident review<br/>Assess SLO achievability]
        FB[Fast Burn<br/>50-100%] -->|Freeze| N3[Freeze non-critical<br/>deploys, post-mortem]
        CB[Critical Burn<br/>> 100%] -->|Emergency| N4[Full freeze, leadership<br/>escalation]
    end
```

| Burn Rate         | Consumption Rate     | Action                                                                     | Deployments Allowed          |
| ----------------- | -------------------- | -------------------------------------------------------------------------- | ---------------------------- |
| **Slow burn**     | < 25% budget/month   | Monitor — no action                                                        | All changes                  |
| **Moderate burn** | 25–50% budget/month  | Create incident review, assess if SLO is achievable                        | All changes                  |
| **Fast burn**     | 50–100% budget/month | Freeze all non-critical deploys, initiate blameless post-mortem            | Hotfixes + SLO-recovery only |
| **Critical burn** | > 100% budget/month  | Full deployment freeze, emergency incident response, leadership escalation | None                         |

### Deployment Gates

| Budget Remaining | Allowed Deployments                                   |
| ---------------- | ----------------------------------------------------- |
| > 50%            | All changes                                           |
| 25–50%           | Hotfixes and SLO-recovery changes only                |
| < 25%            | Emergency hotfixes only (CTO approval required)       |
| 0% (exhausted)   | Full freeze until next budget window or CTO exception |

### SLO Violation Response

Multi-window burn-rate alerting with different sensitivity per window:
- **1h window:** Burn rate > 10× → P0 (imminent budget exhaustion)
- **6h window:** Burn rate > 5× → P1 (fast consumption)
- **24h window:** Burn rate > 2× → P2 (moderate consumption)
- **7d window:** > 25% of monthly budget consumed → P2 (trending)

Engineering team triages within 1 hour during business hours, 4 hours outside.
Blameless post-mortem required if any SLO is breached for 2 consecutive windows.

## Monitoring & Enforcement

### 1. SLA Timers

Every order has a set of `SLA_TIMER` events in its history. If a timer expires (e.g., `STORE_ACCEPTED` not reached in
90s), the **Order Service** triggers an automated escalation to the Support Dashboard.

### 2. The 2 AM Drill

A periodic automated load test simulating a surge of 10x normal order volume to verify that p99 latencies remain within
SLO limits under stress.

### 3. AGENTS.md Audit

The `pnpm eco audit` command enforces invariants that protect these SLAs, such as preventing synchronous analytics calls
on the critical request path.

## SLO Dashboard & Error Budget Tracking

### Prometheus Recording Rules

```yaml
# Burn-rate over 1h, 6h, 24h windows
record: slo:burn_rate_1h
expr: |
  (1 - (
    sum(rate(http_requests_total{status=~"5.."}[1h])) /
    sum(rate(http_requests_total[1h]))
  )) / 0.999

# Error budget remaining (percentage)
record: slo:error_budget_remaining
expr: |
  1 - (
    sum(rate(http_requests_total{status=~"5.."}[30d])) /
    sum(rate(http_requests_total[30d]))
  ) / (1 - 0.999)
```

### Dashboard Layout (Grafana)

| Panel | Data Source | Refresh | Alert |
|---|---|---|---|
| **SLO Burn Rate (1h/6h/24h)** | Prometheus | 30s | > 25% of budget consumed in 7d -> P2 |
| **Error Budget Remaining (%)** | Prometheus | 30s | < 50% remaining -> P1 |
| **p95/p99 Latency per Service** | Prometheus | 15s | > 200ms order path -> P1 |
| **Latency Trend (7d/30d/90d)** | Prometheus | 1h | Gradual degradation detection |
| **Error Budget Spend (30d window)** | Prometheus | 1h | Weekly burn-down view |
| **Service Error Rate per Service** | Prometheus | 15s | Any service > 1% -> P2 |
| **RED Metrics per Service** | Prometheus | 15s | Request rate, errors, duration |
| **Saturation per Service** | Prometheus | 30s | DB pool %, queue depth, cache hit rate |
| **Deployment Gate Status** | CI webhook | Per-deploy | Budget exhausted -> block deploys |
| **SLA Timer Breaches** | Order service logs | 30s | Any SLA timer expired -> P0 |
| **Async Processing Lag** | Prometheus | 30s | Consumer lag > 5s, CDC lag > 2s -> P2 |

### Alert Routing

| Severity | Channel | Response Time | Action |
|---|---|---|---|
| P0 (budget exhausted, SLA breach) | PagerDuty + Slack | < 5 min | Full incident response |
| P1 (fast burn, > 50% in 7d) | PagerDuty | < 15 min | Triage and assess |
| P2 (moderate burn, > 25% in 7d) | Slack | < 1 hour | Create incident review |
| P3 (slow burn, trending) | Slack (weekly digest) | Next business day | Monitor |

### Deployment Gating Automation

The CI pipeline checks error budget before allowing a non-hotfix deploy:

```bash
# pseudo-code: CI gate script
budget_remaining=$(curl -s prometheus.internal/api/v1/query \
  --data-urlencode 'query=slo:error_budget_remaining' | jq '.data.result[0].value[1]')

if (( $(echo "$budget_remaining < 0.25" | bc -l) )); then
  echo "Error budget below 25%. Only hotfixes allowed."
  exit 1
fi
```
