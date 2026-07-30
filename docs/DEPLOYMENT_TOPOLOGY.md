# Deployment Topology

**Last Updated:** 2026-07-24
**Status: Partial**

> Stage 1 ships Docker images for **monolith** + **ws-gateway** (see app Dockerfiles + deploy workflow). Multi-service
> mesh, blue/green per microservice, and full IaC topology below mix **live CI/CD** with **Planned** Stage 2+ layout.
> Live processes: [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md), [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md).

---

## Environment Topology

| Environment | Purpose | Cluster | Data | Access | Auto-shutdown |
|---|---|---|---|---|---|
| **Dev** | Local development | Docker Compose | Synthetic | Developer machine | Manual |
| **CI** | Per-PR validation | Ephemeral (GitHub Actions) | Fresh per run | CI runner | After job |
| **Staging** | Pre-production validation | GKE `staging` cluster | Anonymized prod snapshot | Engineering team | 8pm–8am weekdays, all weekend |
| **Canary** | 1% production traffic | GKE `prod` cluster (canary pool) | Production | SRE + CI | N/A |
| **Production** | Live user traffic | GKE `prod` cluster (regional) | Production | SRE only | N/A |

### Environment Promotion Flow

```
Developer → Dev (local) → PR → CI (ephemeral) → Merge → Staging (auto-deploy)
                                                          ↓
                                                   Canary (1%) → Production (graduated rollout)
```

## Kubernetes Cluster Design

### Namespace Layout

| Namespace | Workloads | Network Policy |
|---|---|---|
| `core-order` | Order, Payment, Payout, State Machine | Strict — only API Gateway ingress |
| `discovery` | Catalog, Search, Cart, User, Recommendations | Open within namespace |
| `ecosystem` | B2B Supply, Quick Commerce, Moderation | Open within namespace |
| `platform` | Temporal, Redpanda, Typesense, OpenSearch | Internal only |
| `data` | PostgreSQL, Redis, ScyllaDB | Internal only, no egress |
| `observability` | Prometheus, Grafana, OpenSearch, Jaeger | Internal only |
| `ingress` | API Gateway, WebSocket Gateway | Public ingress |

### Node Pool Strategy

| Pool | Instance Type | Workloads | Spot/On-Demand | Min/Max Nodes |
|---|---|---|---|---|
| `critical` | e2-standard-4 | Order, Payment, API Gateway | On-demand | 3/20 |
| `standard` | e2-standard-4 | Catalog, Cart, User, Notification | Spot (PDB: 2) | 2/30 |
| `batch` | e2-standard-2 | Analytics, Payout batch jobs | Spot | 0/10 |
| `data` | e2-highmem-8 | Redis, Temporal, Redpanda | On-demand | 3/6 |

## CI/CD Pipeline

### Pipeline Stages

```mermaid
flowchart LR
    A[PR Created] --> B[Typecheck]
    B --> C[Unit Tests]
    C --> D[Integration Tests]
    D --> E[PACT Verification]
    E --> F[Build Docker Image]
    F --> G[Deploy to Staging]
    G --> H[Smoke Tests]
    H --> I[Load Test (hot path)]
    I --> J{Merge Gate}
    J -->|Pass| K[Merge to main]
    J -->|Fail| L[Fix and re-push]
```

### Post-Merge Pipeline

```
Merge → Build & Tag → Deploy to Staging → E2E Tests →
  → Canary Deploy (1%, 1h) → Ring A (10%, 4h) → Ring B (25%, 8h) →
  → Ring C (50%, 12h) → Full (100%) → Cleanup
```

### CI/CD Toolchain

| Stage | Tool | Purpose |
|---|---|---|
| CI orchestration | GitHub Actions | Pipeline definition, matrix builds |
| Caching | Turborepo remote cache | Build artifact caching |
| Container registry | Google Artifact Registry | Docker image storage |
| Deploy | Helm + ArgoCD | K8s manifest management + GitOps sync |
| Secret management | GCP Secret Manager + External Secrets Operator | Secrets injection |
| Image build | Docker BuildKit (multi-stage) | Minimal production images |

## Container Strategy

### Multi-Stage Build

```dockerfile
# Stage 1: Install dependencies + build
FROM node:24-alpine AS builder
WORKDIR /app
COPY pnpm-lock.yaml ./
RUN corepack enable && pnpm fetch
COPY . .
RUN pnpm build --filter @faltu/order-service

# Stage 2: Production runtime — only dist + production deps
FROM node:24-alpine AS runner
WORKDIR /app
COPY --from=builder /app/apps/backend/order/dist ./dist
COPY --from=builder /app/node_modules/.pnpm ./node_modules/.pnpm
COPY --from=builder /app/pnpm-lock.yaml ./
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
USER appuser
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3002/health || exit 1
CMD ["node", "dist/server.js"]
```

### Image Tagging Convention

| Tag | Format | Example | Retention |
|---|---|---|---|
| Latest | `werone/{service}:latest` | `werone/order:latest` | 7 days |
| Git SHA | `werone/{service}:{sha}` | `werone/order:a1b2c3d4` | 30 days |
| Version | `werone/{service}:{version}` | `werone/order:1.2.3` | 90 days |
| PR | `werone/{service}:pr-{number}` | `werone/order:pr-456` | PR lifetime |

## DNS & Certificate Strategy

| Domain | Target | TLS |
|---|---|---|
| `api.werone.app` | API Gateway (prod) | Let's Encrypt (Auto) |
| `sandbox.werone.app` | API Gateway (staging) | Let's Encrypt (Auto) |
| `*.werone.app` | Wildcard (future subdomains) | Let's Encrypt (Auto) |
| `pact.faltu.internal` | PACT broker (VPC-internal) | Internal CA |
| `grafana.werone.app` | Grafana (prod) | Google-managed |

## Service-Level Resilience (App-Layer, Stage 1-2)

| Concern | Pattern | Implementation |
|---|---|---|
| Traffic management | Express reverse proxy + round-robin DNS | Gateway :3000 routes by path prefix |
| Fault injection | opossum circuit breaker + nock | HTTP client wrapper, injectable in tests |
| mTLS | GCP VPC firewall + service account tokens | Internal network policy, Stage 2: JWT per service |
| Observability | OpenTelemetry + Prometheus client | Per-service /metrics endpoint, OTEL collector |

## Secrets Management

| Secret Type | Storage | Injection |
|---|---|---|
| Database passwords | GCP Secret Manager | External Secrets Operator → K8s Secret |
| API keys (Razorpay, Firebase) | GCP Secret Manager | External Secrets Operator → env vars |
| JWT signing keys | GCP Secret Manager + HSMs | Sidecar container mount |
| TLS certificates | GCP Certificate Manager | Ingress controller auto-provision |

All secrets are rotated every 90 days. Rotation triggers a notification to SRE 14 days before expiry.

## Reference

- [ARCHITECTURE.md](ARCHITECTURE.md): System architecture overview
- [COST_OPTIMIZATION.md](COST_OPTIMIZATION.md): Infrastructure cost optimization
- [SETUP.md](SETUP.md): Local development setup
- [DISASTER_RECOVERY.md](DISASTER_RECOVERY.md): DR plans and RTO/RPO
