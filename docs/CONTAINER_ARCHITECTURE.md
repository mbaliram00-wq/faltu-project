# Container Architecture

**Last Updated:** 2026-07-25
**Status: Partial** — Dockerfiles exist for monolith and ws-gateway; tagging/scanning hardening Planned.

> **Related:** [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) · [DEPLOYMENT_TOPOLOGY.md](./DEPLOYMENT_TOPOLOGY.md) · [SECURITY.md](./SECURITY.md)

---

## 1. Images (Stage 1)

| Service | Dockerfile | Image name (deploy.yml) |
| --- | --- | --- |
| Monolith | `apps/backend/monolith/Dockerfile` | `ghcr.io/<repo>/monolith:latest` |
| WS gateway | `apps/backend/ws-gateway/Dockerfile` | `ghcr.io/<repo>/ws-gateway:latest` |

Local stack: root `docker-compose.yml` for Postgres/Redis (and app services as configured).

## 2. Patterns

- Multi-stage builds (build TS → runtime Node image)
- Copy OpenAPI/docs as needed for `/openapi.json` resolution
- Non-root user recommended for production images (verify Dockerfiles and tighten if missing)
- Pin base image digests when hardening for prod

## 3. Tagging strategy

| Tag | Use |
| --- | --- |
| `latest` | Current deploy.yml behavior |
| `<git-sha>` | **Recommended** immutable prod |
| `vX.Y.Z` | Human releases |

## 4. Security

- Scan images in CI (Planned)
- No secrets baked into layers — inject at runtime
- Minimal OS packages

## 5. Local build

```bash
docker build -f apps/backend/monolith/Dockerfile -t werone-monolith:local .
docker build -f apps/backend/ws-gateway/Dockerfile -t werone-ws:local .
```

## 6. References

- [RELEASE_PROCESS.md](./RELEASE_PROCESS.md)
- [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md)
