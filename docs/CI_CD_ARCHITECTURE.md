# CI/CD Architecture

**Last Updated:** 2026-07-25
**Status: Implemented (Stage 1)** — documents live GitHub Actions; multi-env promotion and canaries are Planned.

> **Related:** [RELEASE_PROCESS.md](./RELEASE_PROCESS.md) · [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) · [SECURITY.md](./SECURITY.md) · [MONOREPO.md](./MONOREPO.md)

---

## 1. Overview

```mermaid
flowchart LR
  PR[Pull Request] --> Gate[CI gate job]
  Gate --> Int[Integration job]
  Gate --> Merge[Merge to main]
  Merge --> Deploy[Deploy workflow]
  Deploy --> GHCR[GHCR images]
  GHCR --> Run[Runtime host restart]
```

| Workflow | File | Trigger |
| --- | --- | --- |
| CI | `.github/workflows/ci.yml` | `push`/`pull_request` to `main` |
| Deploy | `.github/workflows/deploy.yml` | `push` to `main` |

## 2. CI — gate job

Runs on `ubuntu-latest`, Node **24**, pnpm **10**:

| Step | Command / action | Purpose |
| --- | --- | --- |
| Install | `pnpm install` | Workspace deps |
| Typecheck | `pnpm typecheck` | TS correctness |
| Lint | `pnpm lint` | ESLint |
| Unit tests | `pnpm test` | Vitest unit suite |
| Build | `pnpm build` | `pnpm -r build` |
| API contract | `pnpm check:api-contract` | OpenAPI ↔ routes ↔ matrix |
| Docs quality | `pnpm check:docs` | Internal links / doc gates |

## 3. CI — integration job

Depends on gate. Provisions:

| Service | Image | Port mapping |
| --- | --- | --- |
| PostgreSQL 17 | `postgres:17` | 5434→5432 |
| Redis 7 | `redis:7-alpine` | 6379 |

Then: `prisma migrate deploy` → seed → build/start monolith → integration tests (`pnpm test:integration` path as configured in workflow).

## 4. Deploy workflow

Two jobs (monolith, ws-gateway):

1. Checkout + install (monolith job)
2. `docker build` with service Dockerfile
3. `docker push` to `ghcr.io/${{ github.repository }}/<service>:latest`

**Stage 1 limits:** no staging environment, no SHA tags required, no automated k8s/ECS apply, no smoke test post-push. Operators must pull and run images.

## 5. Local parity commands

```bash
pnpm verify   # typecheck + test + lint + build + contract + docs
pnpm test:integration
pnpm eco dev  # local runtime via project scripts
```

## 6. Secrets & credentials

| Secret | Used for |
| --- | --- |
| `GITHUB_TOKEN` / GHCR auth | Image push (configure registry permissions on the repo) |
| Runtime `JWT_SECRET`, `DATABASE_URL`, `REDIS_URL` | **Not** in CI unit gate; required on deploy host |

Never commit production secrets. See [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md) and [ENV.md](./ENV.md).

## 7. Branch protection (recommended)

Require before merge to `main`:

- CI gate job
- Integration job
- At least one code review
- Up-to-date branch

Exact GitHub settings live in repo admin UI (not in this file).

## 8. Caching

- Actions `setup-node` with `cache: pnpm`
- pnpm content-addressable store reduces install time

## 9. Failure playbook

| Failure | First action |
| --- | --- |
| typecheck/lint | Fix locally with same Node 24 |
| unit test | Run `pnpm test` path; check flake vs real regression |
| contract check | Update `openapi.yml` + matrix + handlers together |
| docs check | Fix broken links / required headers |
| integration | Check Postgres/Redis service health in Actions log |
| deploy push denied | GHCR package permissions / login |

## 10. Roadmap (Planned)

- Image tags per git SHA
- Staging environment + promote to prod
- SBOM + image vulnerability scan
- OIDC to cloud without long-lived keys
- Canary / blue-green

## 11. References

- [CONTAINER_ARCHITECTURE.md](./CONTAINER_ARCHITECTURE.md)
- [TEST_CATALOG.md](./TEST_CATALOG.md)
- [CONTRIBUTING.md](./CONTRIBUTING.md)
