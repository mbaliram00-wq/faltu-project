# CI/CD Architecture

**Last Updated:** 2026-11-15
**Status: Partial** — documents current workflows and a verified runner-allocation incident; merge enforcement and deployment automation are not currently operational.

> **Related:** [RELEASE_PROCESS.md](./RELEASE_PROCESS.md) · [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) · [SECURITY.md](./SECURITY.md) · [MONOREPO.md](./MONOREPO.md)

---

## 1. Overview

```mermaid
flowchart TB
  PR[Pull Request to master] --> G[CI gate]
  PR --> I[Postgres + Redis integration]
  PR --> D[Docker image builds]
  G --> R[Required CI result]
  I --> R
  D --> R
  R -->|Verified pass + review| M[Manual merge to master]
  M --> O[Operator-managed build / deploy]
  O --> H[Runtime smoke checks]
```

| Workflow | File | Trigger |
| --- | --- | --- |
| CI | `.github/workflows/ci.yml` | Push to `master` or `rebuild`; PRs targeting `master` and two explicitly listed legacy fix branches |
| Mobile CI | `.github/workflows/mobile-ci.yml` | Path-aware PRs for mobile/package changes; push to `main` or `master` |
| E2E Buyer Smoke | `.github/workflows/e2e-mobile.yml` | Manual `workflow_dispatch` only |
| Deploy | Not present | No automated deploy or GHCR publish workflow exists |

## 2. CI — gate job

Runs on `ubuntu-latest`, Node **24**, pnpm **10**:

| Step | Command / action | Purpose |
| --- | --- | --- |
| Install | `pnpm install` | Workspace deps |
| Full gate | `pnpm verify` | typecheck + lint + unit tests + build + workspace + API contract + docs — identical to the local pre-push hook (`package.json` `verify`), so CI can never pass what the hook rejects |

## 3. CI — integration job

Depends on gate. Provisions:

| Service | Image | Port mapping |
| --- | --- | --- |
| PostgreSQL 17 | `postgres:17` | 5434→5432 |
| Redis 7 | `redis:7-alpine` | 6379 |

Then: `prisma db push` + seed → build/start monolith (with `RATE_LIMIT_MAX=100000`) → integration tests (`vitest.integration.ts`) → build/start ws-gateway → `pnpm demo:e2e` (full lifecycle smoke against the running monolith + gateway) → `pnpm ws:smoke` (Redis fan-out round-trip).

## 4. Build and deployment boundary

**No `deploy.yml` exists.** The `docker` job in `.github/workflows/ci.yml` builds the monolith and ws-gateway images but never pushes them to GHCR. Operators must build, tag, publish and run images through an approved deployment environment. Do not describe the current workflow as continuous deployment.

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
| Runtime `OTP_HMAC_SECRET`, `DATABASE_URL`, `REDIS_URL` | **Not** in CI unit gate; required on deploy host |

Never commit production secrets. See [SECRETS_MANAGEMENT.md](./SECRETS_MANAGEMENT.md) and [ENV.md](./ENV.md).

## 7. Branch protection and interim manual gate

### Verified state (2026-11-15)

- Default branch is `master`, not `main`.
- GitHub branch metadata reports `master.protected=false`; required status-check enforcement is off.
- The private repository's ruleset endpoint returned HTTP 403 with GitHub's message that repository rulesets require GitHub Pro or a public repository. Keep Faltu private; do not expose source code as a workaround.
- The connected integration cannot write classic branch protection/rulesets.

### Intended protected-branch policy

When the repository plan supports private-repository protection and runner-backed checks are healthy, require:
- Pull requests targeting `master`; disable force pushes and branch deletion.
- At least one independent approval where the team has another reviewer.
- Required conversations resolved and branch up to date.
- The exact CI aggregate check observed as successful on a real runner.
- Mobile CI for PRs that modify mobile apps, packages, lockfiles or workflow configuration.
- Expo SDK migration checks only for branches where that matrix is applicable.

Do not configure a required context by guessing its name. First obtain a successful current-head run and use GitHub's exact check context.

### Interim control while plan-blocked

Until then, follow [RELEASE_PROCESS.md §14](./RELEASE_PROCESS.md):
- All routine changes use feature branches and PRs.
- Attach exact-head `pnpm verify`, guarded PostgreSQL/Redis integration, migration-chain and Docker results as applicable.
- Record the tested SHA and repeat verification after any head change.
- Require reviewer sign-off where available. Do not merge high-risk changes without independent verification.
- Zero-step Actions failures are blockers, never passes.

This is a documented human process only. It does not technically prevent direct pushes or force pushes.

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


## 12. Runner allocation incident — 2026-11-15

The current failure mode is scheduler/runner allocation, not an observed repository test failure.

- CI run [43689716832](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43689716832) for PR #237: gate, integration and Docker jobs report `runner_id=0`, empty runner names and zero steps; required result also has zero steps.
- Mobile CI run [43690310548](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43690310548) for PR #236: all 18 applicable matrix jobs report `runner_id=0`, empty runner names and zero steps.
- No `pnpm`, TypeScript, Prisma, Docker or Android command ran in those jobs.

Owner checks:
1. Repository Settings → Actions → General: confirm Actions are enabled and permitted.
2. Check account-level hosted-runner availability, billing/spending limits, concurrency limits and any scheduler annotations in the GitHub UI.
3. Re-run the minimal CI and a current PR head after the setting/entitlement issue is resolved.
4. Only consider the gate restored after at least one current-head run has a real runner assignment, step logs and successful required jobs.

Do not change workflow semantics to convert scheduler failures into success. The GitHub connector cannot inspect account billing/hosted-runner entitlement or modify those account settings.
