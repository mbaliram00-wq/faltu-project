# Real-Time Ops Dashboard — I3

**Last Updated:** 2026-07-25
**Status: Partial** — WebSocket bridge leg live: ws-gateway mirrors `location.ping`/`location.matched` onto the `ops:fleet` channel (internal roles) and `ops:orders` order transitions; six ops consoles consume live push. Aggregation endpoints + dashboard card live: `GET /ops/metrics` / `GET /ops/alerts` (admin) rendered by admin-web's Ops card. Map view, service-health rows built; 5-minute error ring live on `/ops/metrics` (`errors`) with incident titles derived in `@faltu/utils/ops-incidents`. PagerDuty alerting not built.

> Priority: MEDIUM. Target: admin dashboard + WebSocket bridge for live orders/fleet/SLA.
> Stage 1 has no admin app package; use API + logs for visibility ([OBSERVABILITY.md](./OBSERVABILITY.md)).

## Problem

Ops team has no real-time visibility:

- No way to see active orders across all stores
- No way to monitor fleet utilization
- No way to detect SLA breaches in real-time
- Incident response requires grepping logs manually

## Design: Real-Time Ops Dashboard

### Architecture

```text
┌─────────────────────┐    ┌──────────────────────┐    ┌─────────────────┐
│  Ops Dashboard      │    │  API Gateway          │    │  Analytics      │
│  (Admin App page)   │───►│  /api/admin/*         │───►│  (aggregated    │
│                     │    │                       │    │   metrics)      │
│  ┌───────────────┐  │    │  WebSocket /ws/ops    │    │                 │
│  │ Real-time     │◄─┼────┤  (rider locations,    │    │  PostgreSQL     │
│  │ Map View      │  │    │   order transitions)  │    │  (aggregations) │
│  └───────────────┘  │    └──────────────────────┘    └─────────────────┘
│  ┌───────────────┐  │
│  │ Order List    │  │
│  └───────────────┘  │         ┌──────────────────────┐
│  ┌───────────────┐  │         │  Event Bus            │
│  │ SLA Monitor   │  │         │  (Redpanda)      │
│  └───────────────┘  │         │  order.*, rider.*     │
└─────────────────────┘         └──────────────────────┘
```

### Dashboard Sections

| Section | Data Source | Refresh | Purpose |
|---|---|---|---|
| **Active orders by status** | Analytics aggregation + WebSocket | Real-time | Count of orders in each state (CREATED, PICKING, IN_TRANSIT, etc.) |
| **Fleet map** | Rider location stream via WebSocket | Real-time | Live rider positions, idle vs busy, zone heatmap |
| **SLA heatmap** | Order timers + completion times | Every 5s | Store-level view of SLA timers approaching breach |
| **Surge zones** | Dispatch sector clustering | Every 30s | Geographic zones with demand > supply |
| **Order velocity** | Order event stream | Real-time | Orders/min chart with 5min rolling window |
| **Error rate** | Prometheus | 15s | Per-service error rate, top 5 errors |
| **Recent incidents** | PagerDuty API + system events | Real-time | Active incidents, P0/P1 count, duration |
| **Service health** | Health check endpoints | Every 10s | Green/red per service, uptime % this shift |

### Implementation

| Component | What it does | | --- | -----------|-------------| | WebSocket bridge | Reuses existing `/ws/ops` endpoint
pattern from API Gateway | | React dashboard page | New admin app page with map, list, and charts | | Metrics endpoint |
`/api/admin/metrics` returns aggregated data | | Alerts endpoint | `/api/admin/alerts` returns recent incidents + SLA
breaches |

### Blast Radius

| Affected | Impact | | --- | ----------|--------| | `apps/buyer-app` (admin module) | New ops dashboard page | |
`apps/backend/api-gateway` | New WebSocket channel `/ws/ops` | | `apps/backend/analytics` | New admin metrics endpoints
| | `apps/backend/dispatch` | Surge zone data via admin endpoint |
