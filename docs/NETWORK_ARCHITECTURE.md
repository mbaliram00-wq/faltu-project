# Network Architecture

**Last Updated:** 2026-08-13
**Status: Planned** — Stage 1 is local/docker single-host; production VPC design is target-state.

> **Related:** [DEPLOYMENT_TOPOLOGY.md](./DEPLOYMENT_TOPOLOGY.md) · [SECURITY.md](./SECURITY.md) · [CONTAINER_ARCHITECTURE.md](./CONTAINER_ARCHITECTURE.md) · [ADR-018](./adr/018-app-layer-patterns-defer-service-mesh.md)

---

## 1. Stage 1 topology

```text
Client → :3000 monolith (HTTP)
Client → :3001 ws-gateway (WS/HTTP health)
monolith → Postgres :5434 (host map)
monolith/ws → Redis :6379
monolith/ws-gateway → Redpanda :19092 (Kafka API)
```

No service mesh; no mTLS between processes.

## 1b. Event bus (roadmap 126 + Phase 3) — Kafka mirror + domain events

`ws:broadcast` events published by the monolith are mirrored to Redpanda topic
`werone.events` (JSON envelope `{channel, event, data}`) when `KAFKA_BROKER` is
set. The ws-gateway consumes that topic in addition to Redis and fans out to
subscribed WebSocket clients. **Best-effort:** Kafka failures are logged and
swallowed — Redis pub/sub stays the source of truth.

Phase 3 redpanda integration: the modules' production paths also emit domain
events through an injected bus sink (`createBusEmitter`; envelope `{event, data}`
without a channel). Emitted only when a broker is configured; Redis/Postgres
stay authoritative, the bus is projection/observability.

- Producer: monolith, `createBusProducer` (`@faltu/modules/event-bus`), clientId `werone-monolith`
- Consumers: ws-gateway `createBusConsumer` group `werone-ws-gateway` (override via `KAFKA_CONSUMER_GROUP_ID`; unique group per instance in multi-replica deployments); monolith bus monitor group `werone-monolith-monitor` (structured log of every event)
- Mirrored ws events: `order.substituted`, `order.status`, `dispatch.assigned`
- Domain events: `location.ping` (per validated rider fix), `notification.created` (per persisted inbox row), `fraud.verdict` (per scored order)
- Dev: `docker compose up --profile platform` (redpanda advertises `PLAIN://localhost:19092`); topic auto-create disabled — create with `pnpm tsx create-topic.mjs`

## 2. Target production (outline)

| Layer | Intent |
| --- | --- |
| Edge | TLS termination, WAF, CDN for static |
| Public subnet | Load balancers only |
| Private subnet | App tasks, data stores |
| Egress | Controlled for PSP/SMS/maps |
| Internal | Private DNS; optional mesh later (deferred ADR-018) |

## 3. Trust boundaries

See SECURITY.md threat model. Mobile clients untrusted; data plane trusted only inside private network.

## 4. Ports & protocols

| Port | Protocol | Service |
| --- | --- | --- |
| 443 | HTTPS | Public API (target) |
| 3000 | HTTP | Monolith (dev) |
| 3001 | HTTP/WS | Gateway (dev) |
| 5432/5434 | Postgres | DB |
| 6379 | Redis | Cache/pubsub |
| 19092 | Kafka | Redpanda (dev, host-mapped from 29092) |

## 5. References

- [RATE_LIMITING.md](./RATE_LIMITING.md)
- [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md)
