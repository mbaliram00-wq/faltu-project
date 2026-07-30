# MCP Server for AI-Assisted Operations — I1

**Last Updated:** 2026-07-25
**Status: Planned**

> Priority: HIGH when ops tooling is funded. Package target: `@faltu/ops-mcp-server` (not in workspace yet).
> Stage 1 ops path: [ON_CALL.md](./ON_CALL.md) · [OBSERVABILITY.md](./OBSERVABILITY.md) · [RUNBOOK.md](./RUNBOOK.md).

## Problem

When incidents occur (P0/P1 during dinner rush), on-call engineers must:

1. Manually check `pnpm eco health` across 10 services
2. Grep logs for correlation IDs
3. Cross-reference runbook procedures
4. Execute manual curl commands for recovery

This takes 5-15 minutes per incident. An MCP server lets AI agents (Claude Code, Cursor, etc.) perform these steps
instantly.

## Design: MCP Server for AI-Assisted Operations

### Tools

| Tool | Description | Input | Output | | --- | ------|-------------|-------|--------| | `health_check` | Check health
of all services | `service?: string` | Health status per service | | `get_order` | Get order details + history |
`orderId: string` | Order with full history | | `get_rider_location` | Get latest rider location | `riderId: string` |
Lat, lng, timestamp | | `get_store_status` | Get store status + active orders | `storeId: string` | Store + active order
count | | `transition_order` | Manually transition order status | `orderId, nextStatus, reason` | Updated order | |
`get_incident_runbook` | Get runbook for incident type | `incidentType: string` | Runbook section | |
`check_sla_compliance` | Check SLA compliance for an order | `orderId: string` | SLA status + timers | |
`get_service_logs` | Get recent logs for a service | `service: string, lines?: number` | Log lines | |
`get_system_health` | Get health of all services | — | Health status matrix |

### Resources

| Resource URI | Description | | --- | -------------|-------------| | `runbook://incidents/{type}` | Runbook section for
incident type | | `runbook://sla` | SLA/SLO definitions | | `system://health` | Current system health | |
`system://services` | Service registry with ports and status |

### Prompts

| Prompt | Description | | --- | --------|-------------| | `incident-response` | Guide AI through incident response
protocol | | `order-debug` | Debug a stuck order step by step | | `payment-issue` | Diagnose payment processing issues |

### Architecture

```text
┌─────────────────────────────────────────────────┐
│  AI Agent (Claude Code, Cursor, etc.)           │
│  ┌───────────────────────────────────────────┐  │
│  │  MCP Client                               │  │
│  └──────────────┬────────────────────────────┘  │
└─────────────────┼──────────────────────────────┘
                  │ MCP Protocol (stdio)
┌─────────────────┼──────────────────────────────┐
│  @faltu/ops-mcp-server                        │
│  ┌──────────────┴────────────────────────────┐ │
│  │  MCP Server (Node.js)                     │ │
│  │  - Tools: health, order, rider, store     │ │
│  │  - Resources: runbook, system status      │ │
│  │  - Prompts: incident-response, debug       │ │
│  └──────────────┬────────────────────────────┘ │
│                 │                               │
│  ┌──────────────┴────────────────────────────┐ │
│  │  Adapters                                │ │
│  │  - HTTP clients to each service          │ │
│  │  - Prisma client for direct DB queries    │ │
│  │  - Redis client for event bus inspection  │ │
│  └───────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘
```

### Blast Radius

| Affected | Impact | | --- | ----------|--------| | `@faltu/ops-mcp-server` (new) | New package; no existing consumers
| | `.mcp.json` | Add MCP server entry | | `docs/RUNBOOK.md` | Reference as resource | | All services | Read-only HTTP
queries (no mutation) |
