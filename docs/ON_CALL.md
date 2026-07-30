# On-Call Guide

**Last Updated:** 2026-07-25
**Status: Partial** — process defined for Stage 1; multi-service paging and 24×7 roster are Planned.

> **Audience:** SRE, backend on-call, engineering managers.
> **Related:** [RUNBOOK.md](./RUNBOOK.md) · [INCIDENT_MANAGEMENT.md](./INCIDENT_MANAGEMENT.md) · [OBSERVABILITY.md](./OBSERVABILITY.md) · [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) · [SLA_SLO.md](./SLA_SLO.md)

---

## 1. Purpose

Define how the on-call engineer is notified, what they check first, how they escalate, and how they hand off. Stage 1 surface is small: **monolith** (`:3000`) and **ws-gateway** (`:3001`) plus Postgres and Redis.

## 2. Scope

| In scope (Stage 1) | Out of scope (Planned) |
| --- | --- |
| Monolith HTTP API health and errors | 25-service mesh paging |
| WS gateway connectivity | Mobile crash triage (no apps in repo) |
| Postgres / Redis availability | Multi-region failover |
| Failed deploys (image push / restart) | Customer-facing status page automation |

## 3. Roster model

| Role | Responsibility |
| --- | --- |
| **Primary** | First to respond; owns incident until mitigated or handed off |
| **Secondary** | Engaged if primary does not ACK within SLA, or for SEV-1 |
| **Incident commander** | Optional for SEV-1; coordinates comms (see INCIDENT_MANAGEMENT) |

Until a formal schedule exists, treat the **engineering lead / last deployer** as primary. Record the live roster in your team channel topic (do not hard-code personal contacts in git).

## 4. Severity → page policy

| Severity | Page? | ACK target | Examples (Stage 1) |
| --- | --- | --- | --- |
| SEV-1 | Yes (primary + secondary) | 5 min | All `/health` degraded; data loss; payment confirm mass failure |
| SEV-2 | Yes (primary) | 15 min | Elevated 5xx; Redis down (rate limit fallback); deploy broken |
| SEV-3 | Ticket / business hours | Next day | Non-critical bugs; doc drift |
| SEV-4 | Backlog | — | Cosmetic |

Full severity definitions: [INCIDENT_MANAGEMENT.md](./INCIDENT_MANAGEMENT.md).

## 5. First 15 minutes checklist

```text
1. ACK the page / claim the incident channel
2. Note start time + X-Request-Id samples if available
3. curl monolith /health and ws-gateway /health
4. Check recent deploys (GitHub Actions Deploy workflow, image tags)
5. Check Postgres (connections, disk, recent migrate)
6. Check Redis (PING, memory)
7. Scan structured logs for status>=500 and unhandled errors
8. Decide: mitigate (rollback/restart) vs investigate deeper
9. Post status update to stakeholders template
```

### Health checks

```bash
curl -sS http://<monolith-host>:3000/health | jq .
curl -sS http://<ws-host>:3001/health | jq .
```

- `status: ok` with `database`/`redis` ok → app edge healthy; dig into specific routes.
- `status: degraded` (HTTP 503) → fix the failing dependency first.

### Logs

Stage 1: Pino JSON on stdout. Correlate with `requestId` / `X-Request-Id`. See [OBSERVABILITY.md](./OBSERVABILITY.md).

## 6. Escalation matrix

| Condition | Action |
| --- | --- |
| No ACK in 5 min (SEV-1) | Secondary pages; then manager |
| Data corruption suspected | Escalate to DB owner + stop writes if needed |
| Security incident (leak, abuse) | Follow [SECURITY.md](./SECURITY.md); do not discuss secrets in public channels |
| Vendor outage (future PSP) | Document workaround; no Stage 1 public webhook surface |

Fill names/channels in your private ops runbook; keep this repo free of personal phone numbers.

## 7. Tool access (minimum)

| System | Need |
| --- | --- |
| GitHub Actions | Rerun/cancel deploy; read logs |
| Container host / orchestrator | Restart monolith, ws-gateway |
| Postgres | Read-only for triage; write only with approval |
| Redis | PING / INFO; flush only with approval |
| Logs sink | Query by requestId |

## 8. Communication templates

**ACK**

> Acknowledged SEV-N. Investigating monolith/ws-gateway health. Next update in 15m.

**Mitigated**

> Mitigated. Root cause hypothesis: \<x\>. Monitoring for 30m. Follow-up ticket: \<link\>.

**Resolved**

> Resolved. Summary: \<one paragraph\>. Postmortem: required for SEV-1/2 per INCIDENT_MANAGEMENT.

## 9. Incident vs ticket

- **Incident:** customer-visible or SLO-burning degradation, or security event.
- **Ticket:** single-user bugs, non-urgent debt, doc fixes.

When unsure, open an incident light and downgrade.

## 10. Shift handoff

```markdown
## Handoff YYYY-MM-DD
- Open incidents:
- Deploys in last 24h:
- Known risks / feature flags:
- Follow-ups owed:
```

## 11. Training

1. Complete [ONBOARDING.md](./ONBOARDING.md) (clone → first API call).
2. Shadow one primary shift.
3. Run [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) drills (stop Redis, bad JWT, migrate fail).
4. Read FAILURE_MODES + DISASTER_RECOVERY + BACKUP_RESTORE.

## 12. References

- [RUNBOOK.md](./RUNBOOK.md)
- [FAILURE_MODES.md](./FAILURE_MODES.md)
- [BACKUP_RESTORE.md](./BACKUP_RESTORE.md)
- [RELEASE_PROCESS.md](./RELEASE_PROCESS.md)
- [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md)
