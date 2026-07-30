# Incident Management

**Last Updated:** 2026-07-24
**Status: Partial** (process)

> Process guidance is valid regardless of stage. Technical probes for Stage 1: `GET /health` on `:3000`, WS gateway
> `:3001`, `pnpm eco health`, Docker Compose for Postgres/Redis. Prefer [RUNBOOK.md](./RUNBOOK.md) for Stage 1 curl
> paths; multi-service port maps elsewhere are **Planned**.

---

## Escalation Flow

```mermaid
graph TB
    A["Alert Fires"] --> B{Primary ACK?}
    B -->|Yes| C[Primary drives incident]
    B -->|No, < 5 min| D{Secondary ACK?}
    D -->|Yes| E[Secondary drives incident]
    D -->|No| F[Engineering Lead]
    F --> G[CTO / CEO for P0]

    C --> H{Resolution within SLA?}
    H -->|Yes| I[Resolved]
    H -->|No| J[Escalate up]
    J --> G

    subgraph Communication
        K[Status page update]
        L[Slack #incident channel]
        M[Post-mortem within 72h]
    end

    I --> K --> L --> M
```

## On-Call Schedule

### Rotation Model

| Role              | Model                                   | Shift Duration | Coverage         |
| ----------------- | --------------------------------------- | -------------- | ---------------- |
| Primary on-call   | Weekly rotation (Mon 10:00 → Mon 10:00) | 7 days         | 24×7             |
| Secondary on-call | Same as primary (offset by 1 week)      | 7 days         | Backup + handoff |
| Engineering lead  | Always available                        | —              | Escalation point |
| CTO               | Always available                        | —              | P0 escalation    |

### Rotation Rules

1. **Primary** acknowledges alerts within 5 min during waking hours, 15 min during sleep hours (22:00-08:00)
2. **Secondary** takes over if primary does not acknowledge within the SLA
3. **Handoff** every Monday 10:00 — 30 min overlapping shift for knowledge transfer
4. **No single-person dependency** — every on-call has a designated backup
5. **Follow-the-sun** (Stage 3) — APAC primary with EMEA secondary for 24×7 coverage
6. **Exclusion** — no engineer is on-call more than 1 week in 4, no engineer takes two consecutive rotations

### On-Call Responsibilities

- Monitor alerts (PagerDuty, Slack #alerts, Sentry)
- Acknowledge and triage incoming incidents within SLA
- Drive incident resolution or escalate
- Update status page during customer-facing incidents
- Complete handoff documentation at shift end

---

## Incident Lifecycle

```mermaid
flowchart LR
    A[Detect] --> B[Triage]
    B --> C[Contain]
    C --> D[Investigate]
    D --> E[Remediate]
    E --> F[Resolve]
    F --> G[Post-mortem<br/>within 72h]
    G --> H[Prevent<br/>Runbook + Tests]

    style F fill:#90EE90
    style H fill:#90EE90
```

## Severity Levels

| Level  | Label    | Definition                                             | Response Time     | Escalation       | Examples                                                                     |
| ------ | -------- | ------------------------------------------------------ | ----------------- | ---------------- | ---------------------------------------------------------------------------- |
| **P0** | Critical | Revenue-impacting. Orders failing. Payments broken.    | < 5 min           | CTO + CEO        | Payment webhook down, order creation crashing, DB pool exhaustion, data loss |
| **P1** | High     | Core flow works but impaired. Significant user impact. | < 15 min          | Engineering lead | Slow ETA > 30s, rider location stale, notifications delayed > 5 min          |
| **P2** | Medium   | Non-critical feature broken. Workaround exists.        | < 1 hour          | Team lead        | Analytics dashboard down, admin telemetry stale, audit log writes failing    |
| **P3** | Low      | Cosmetic or minor. No user impact.                     | Next business day | N/A              | Lint failures, doc drift, non-blocking test regressions                      |

### Severity Determination Flow

```
Incident detected
    │
    ▼
Is revenue being lost right now?
    ├── Yes → Are orders failing? → P0
    ├── Yes → Is a core feature degraded? → P1
    └── No
         ├── Is a non-critical feature broken? → P2
         └── Is it cosmetic? → P3
```

---

## Escalation Tree

```
User reports issue / Alert fires
        │
        ▼
  PRIMARY ON-CALL (Engineer)
        │
        ├── Resolved within 5 min (P0) / 15 min (P1)?
        │       └── Yes → Document + close
        │
        ├── Not acknowledged within SLA?
        │       └── SECONDARY ON-CALL (Engineer)
        │               └── Same decision tree
        │
        ├── P0 and not resolved within 15 min?
        │       └── ENGINEERING LEAD
        │               ├── Commandeer resources, make go/no-go decisions
        │               └── Still not resolved within 30 min?
        │                       └── CTO
        │                               └── Company-wide communication, declare SEV-0
        │
        └── P1 and not resolved within 1 hour?
                └── ENGINEERING LEAD
                        └── Assist with resources, extend SLA if needed
```

### Escalation Contacts

| Role              | Primary                 | Secondary           | Channel           |
| ----------------- | ----------------------- | ------------------- | ----------------- |
| Primary on-call   | Rotation schedule       | Secondary on-call   | PagerDuty → Phone |
| Engineering lead  | Name (on-call schedule) | CTO                 | Phone             |
| CTO               | Name                    | CEO                 | Phone             |
| Support team lead | Name                    | Any support manager | Slack + Phone     |

---

## Incident Commander (IC) Protocol

### Roles

| Role                    | Responsibility                                             | Who                                         |
| ----------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| **Incident Commander**  | Drives the incident. Makes decisions. Does NOT debug.      | Primary on-call (or delegated to secondary) |
| **Scribe**              | Takes notes. Records timeline. Updates status page.        | Designated by IC                            |
| **Debugger(s)**         | Investigate root cause. Fix the issue.                     | Secondary on-call + subject matter experts  |
| **Communications Lead** | Updates stakeholders. Posts to status page. Handles media. | Engineering lead or CTO (for P0)            |

### IC Responsibilities

1. **Triage** — Confirm severity, declare incident, assemble team
2. **Communicate** — Post initial Slack message in #incidents, assign roles
3. **Coordinate** — Keep debuggers focused, prevent parallel investigation of same theory
4. **Decide** — Make go/no-go decisions: roll back? failover? block traffic?
5. **Escalate** — If not making progress in 15 min (P0) / 1 hour (P1), escalate
6. **Resolve** — Verify fix, confirm with debuggers, declare incident resolved
7. **Handoff** — Ensure postmortel is scheduled, not just the fix

### What IC Does NOT Do

- ❌ Write code
- ❌ Run database queries
- ❌ Debug individual service issues
- ❌ Get pulled into technical details

---

## Incident Workflow

### 1. Detection

| Source                      | Action                                               |
| --------------------------- | ---------------------------------------------------- |
| PagerDuty alert             | Auto-creates incident in PagerDuty, pages on-call    |
| PagerDuty + Slack workflow  | Auto-creates incident channel in Slack with IC template pre-filled |
| Slack #alerts               | Engineer acknowledges within 5 min or auto-escalates |
| Sentry error spike          | Auto-creates PagerDuty incident if > 5× baseline     |
| Prometheus alertmanager     | P0/P1 alerts auto-create PagerDuty incident + Slack channel via webhook |
| Customer report via support | Support agent tags as incident in Slack #incidents   |
| Manual (engineer finds it)  | Engineer declares incident in #incidents             |

### 2. Declaration

The moment someone says "this might be a P0/P1," it's an incident. The on-call posts to #incidents:

```
🚨 INC-2026-07-18-001 DECLARED
Severity: P0
Service: Payment Service
Started at: 2026-07-18T14:30:00Z
Detected by: Alert (payment_success_rate < 95%)
IC: @primary-oncall
Debuggers: @secondary-oncall
Comms: @eng-lead

Current impact: Payment webhooks returning 503. ~30% of orders stuck in PENDING_PAYMENT.
Action: Investigating. No Buyer communication yet.
Next update: 5 min
```

### 2.5 Incident Metrics

Every incident is tracked with three operational metrics:

| Metric | Definition | Target | Tool |
|---|---|---|---|
| **MTTD** (Mean Time to Detect) | Time from incident start to first alert/declaration | < 1 min for P0, < 5 min for P1 | PagerDuty alert timestamps |
| **MTTR** (Mean Time to Resolve) | Time from incident start to verified resolution | < 30 min P0, < 2 h P1 | PagerDuty incident duration |
| **MTBF** (Mean Time Between Failures) | Time between consecutive P0/P1 incidents | > 7 days (target) | Tracked in quarterly trend review |

Metrics are recorded in the post-mortem document (template below) and aggregated quarterly.

### 2.6 Game Days / Incident Drills

Quarterly game days simulate high-severity scenarios to validate runbooks and team readiness:

| Scenario | Frequency | Validation |
|---|---|---|
| Payment service unresponsive | Quarterly | Circuit breaker opens, fallback to secondary PSP, ops alerted within 5 min |
| Database connection pool exhaustion | Quarterly | PgBouncer max pool reached, degradation mode activates, on-call paged |
| Redis cache cluster failure | Quarterly | State tier redirects to persistence, cache tier serves stale data, auto-recovery |
| Redpanda broker failure | Quarterly | Consumer group rebalancing completes within 30s, no message loss |
| Dependency chain cascade | Bi-annual | Bulkheads contain failure to one service, no cascading timeout storm |

Each drill has a pre-defined scenario card with: expected behaviour, success criteria, rollback trigger (if it goes wrong). Drills are run during low-traffic hours with a designated Safety Officer who can abort.

### 3. Investigation

- IC assembles war room (Slack channel + Zoom bridge)
- Debuggers work in parallel, reporting findings to IC
- Scribe records timeline in channel thread
- IC updates incident message every 5 min (P0) / 15 min (P1)

### 4. Resolution

```
✅ INC-2026-07-18-001 RESOLVED
Time to resolve: 23 min
Root cause: Razorpay webhook secret rotation propagated to production before staging validation
Fix: Rolled back webhook secret to previous value, validated rotation process
Impact: 1,234 orders delayed (avg 12 min extra), zero lost orders or revenue
Verification: Payment success rate back to 98.5%, all delayed orders processing
Postmortem: Scheduled for 2026-07-19 11:00 IST
```

### 5. Communication Templates

#### Initial Notification (to stakeholders)

```
We are currently investigating an issue affecting [service/feature].
Started at: [time]
Impact: [what users are experiencing]
ETA: [next update in X min]
Status: Investigating
```

#### Progress Update

```
Update [N]: We have identified the issue as [root cause].
Mitigation: [what we're doing to fix it]
Impact update: [any change to affected users/systems]
Next update: [time]
```

#### Resolution

```
The issue has been resolved as of [time].
Root cause: [one-line explanation]
Impact: [orders affected, revenue impact, user impact]
Action items: [what we're doing to prevent recurrence]
Full postmortem: [link to postmortem document]
```

#### Customer-Facing (Status Page)

```
We experienced [brief description of issue] from [start time] to [end time].
During this time, [impact on customers]. All systems are now operational.
We apologize for the inconvenience. We've taken the following steps to prevent recurrence: [steps].
```

---

## Postmortem Process

### Timeline

| Phase                       | Timing                   | Owner            |
| --------------------------- | ------------------------ | ---------------- |
| Incident resolved           | —                        | IC               |
| Fix verified                | +30 min                  | Debuggers        |
| Postmortem scheduled        | +24 hours                | IC               |
| Postmortem document drafted | +48 hours                | IC + Debuggers   |
| Postmortem review meeting   | +72 hours                | Engineering lead |
| Action items tracked        | +1 week                  | Engineering lead |
| Action items completed      | Varies (tracked in Jira) | Assigned owner   |

### Postmortem Template

```markdown
# Postmortem: [INC-YYYY-MM-DD-NNN]

## Incident Summary

- **Date:** YYYY-MM-DD
- **Duration:** [X] minutes
- **Severity:** P0/P1/P2
- **Services affected:** [list]
- **User impact:** [orders affected, lost revenue, Buyer complaints]

## Timeline (UTC)

| Time  | Event                                     |
| ----- | ----------------------------------------- |
| 14:30 | Alert fired: payment_success_rate < 95%   |
| 14:31 | Primary on-call acknowledged              |
| 14:32 | Incident declared P0                      |
| 14:35 | Webhook verification failing — identified |
| 14:38 | Decision: rollback webhook secret         |
| 14:42 | Rollback deployed                         |
| 14:48 | Payment success rate recovering           |
| 14:53 | All orders processing normally            |
| 14:53 | Incident resolved                         |

## Root Cause

[Detailed explanation of what went wrong. Include sequence of events, system interactions, and relevant logs/metrics.]

## Contributing Factors

- [ ] Factor 1: Staging validation gap
- [ ] Factor 2: Missing runbook for secret rotation
- [ ] Factor 3: Alert threshold too high (didn't fire until 5% failure)

## What Went Well

- [ ] On-call responded within 1 min
- [ ] Rollback decision made quickly
- [ ] Communication was clear and frequent

## What Went Wrong

- [ ] No runbook for webhook secret rotation
- [ ] Staging was not updated before production
- [ ] No monitoring on webhook verification failures (only success rate)

## Action Items

| #   | Action                                               | Owner   | Due        | Tracking |
| --- | ---------------------------------------------------- | ------- | ---------- | -------- |
| 1   | Create runbook for Razorpay webhook secret rotation  | [Owner] | YYYY-MM-DD | JIRA-123 |
| 2   | Add monitoring for webhook verification failures     | [Owner] | YYYY-MM-DD | JIRA-124 |
| 3   | Automate secret rotation validation in staging       | [Owner] | YYYY-MM-DD | JIRA-125 |
| 4   | Lower alert threshold to 2% for payment success rate | [Owner] | YYYY-MM-DD | JIRA-126 |

## Lessons Learned

[What would you tell your future self about this incident?]

## Blameless Statement

This incident was caused by system gaps, not individual mistakes. The action items above are designed to close those
gaps. No disciplinary action is associated with this postmortem.
```

### Postmortem Rules

1. **Blameless** — Postmortems find system gaps, not personal failures. "Root cause" is never "an engineer made a
   mistake."
2. **No hero culture** — If someone stayed up all night fixing this, that's a problem, not a virtue. The system should
   have prevented the incident.
3. **Action items tracked** — Every postmortem produces Jira tickets with owners and due dates. Unresolved action items
   are reviewed weekly.
4. **Trend analysis** — Quarterly review of all postmortems to identify recurring patterns.
5. **Public (within company)** — Postmortems are visible to all engineers. No blaming, no hiding.

---

## Operational Readiness Checklist

Before any service goes to production, it must pass this checklist:

- [ ] On-call rotation established for the service
- [ ] Runbook documented (see RUNBOOK.md template)
- [ ] Monitoring dashboards created (RED metrics)
- [ ] Alerts configured with appropriate thresholds
- [ ] PagerDuty integration active
- [ ] Error budget defined (see SLA_SLO.md)
- [ ] Load test completed (see LOAD_TESTING.md)
- [ ] Chaos experiment passed (see TESTING_STRATEGY.md)
- [ ] Postmortem template filled with known failure scenarios
- [ ] Escalation contacts documented

---

## Tooling

| Tool                  | Purpose                                            | URL                                     |
| --------------------- | -------------------------------------------------- | --------------------------------------- |
| PagerDuty             | Alert routing, on-call schedule, incident tracking | `https://faltu.pagerduty.com`           |
| Slack                 | War room communication, alerts channel             | `#incidents`, `#alerts`                 |
| Sentry                | Error tracking, release health                     | `https://sentry.io/organizations/faltu` |
| Status page           | Customer-facing status                             | `https://status.faltu.app`              |
| Zoom / Google Meet    | War room bridge                                    | Auto-created via Slack workflow         |
| Jira                  | Action item tracking                               | `https://faltu.atlassian.net`           |
| FireHydrant (Stage 2) | Integrated incident management platform            | Evaluation in progress                  |
