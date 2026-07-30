# Network Architecture

**Last Updated:** 2026-07-25
**Status: Planned** — Stage 1 is local/docker single-host; production VPC design is target-state.

> **Related:** [DEPLOYMENT_TOPOLOGY.md](./DEPLOYMENT_TOPOLOGY.md) · [SECURITY.md](./SECURITY.md) · [CONTAINER_ARCHITECTURE.md](./CONTAINER_ARCHITECTURE.md) · [ADR-018](./adr/018-app-layer-patterns-defer-service-mesh.md)

---

## 1. Stage 1 topology

```text
Client → :3000 monolith (HTTP)
Client → :3001 ws-gateway (WS/HTTP health)
monolith → Postgres :5434 (host map)
monolith/ws → Redis :6379
```

No service mesh; no mTLS between processes.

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

## 5. References

- [RATE_LIMITING.md](./RATE_LIMITING.md)
- [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md)
