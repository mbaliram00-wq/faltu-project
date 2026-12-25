# CI/CD Architecture

**Last Updated:** 2026-12-25
**Status:** Partial — workflow configuration and a dated runner incident. Check the current run and repository settings for enforcement.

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
  M -->|Manual approval| P[Publish images to GHCR]
  P -->|Separate approval| O[Operator deployment]
  O --> H[Runtime smoke checks]
```

| Workflow | File | Trigger |
| --- | --- | --- |
| CI | `.github/workflows/ci.yml` | Push to `master` or `rebuild`; PRs targeting `master` and two explicitly listed legacy fix branches |
| Mobile CI | [mobile-ci.yml](../.github/workflows/mobile-ci.yml) | Matching paths on PRs to any base and on pushes to `main` or `master` |
| Android debug APKs | [android-apk-build.yml](../.github/workflows/android-apk-build.yml) | Manual dispatch or matching paths on pushes to `master` |
| Docker | [docker.yml](../.github/workflows/docker.yml) | Manual dispatch or matching paths on PRs to `master` and pushes to `master` or `rebuild` |
| Security | [security.yml](../.github/workflows/security.yml) | PRs to `master`, pushes to `master` or `security/**`, weekly schedule or manual dispatch |
| [E2E Buyer (Maestro)](TESTING_STRATEGY.md#e2e-tests) | [`.github/workflows/e2e-mobile.yml`](../.github/workflows/e2e-mobile.yml) | Manual `workflow_dispatch` with `smoke` (default) or `regression` |
| Publish images to GHCR | [ghcr-publish.yml](../.github/workflows/ghcr-publish.yml) | Manual `workflow_dispatch` with `confirm` set to `publish` |
| Deploy | Not present | No automated deploy workflow or `deploy.yml` exists |

## Read-only Actions run diagnosis (runner allocation blocker #54)

Use the source-backed diagnostic when an Actions run fails, rather than assuming TypeScript or tests failed:

```bash
# Use a GitHub token with Actions read permission for this repository.
# Do not commit, paste or print the token.
GH_TOKEN="$(gh auth token)" node scripts/diagnose-actions-run.mjs <numeric-run-id>

# Offline classifier unit tests (Node built-in runner; no pnpm or database needed)
node --test scripts/diagnose-actions-run.test.mjs
```

The built-in Node test also runs from root `pnpm verify` on the supported toolchain. Its mock-fetch tests do not require a GitHub token, do not make network requests, and never alter runner settings.

The script reads run/job metadata only. `PRE_RUNNER_FAILURE` means at least one failed job has neither a reported runner assignment nor steps; it does **not** identify the underlying GitHub infrastructure/account cause or prove application tests failed. `EXECUTED_JOB_FAILURE` means a failed job has recorded steps, which must be examined individually. `MIXED_PRE_RUNNER_AND_EXECUTED_FAILURE` means both types are present. A run with no recorded failures is **not** proof that required jobs completed: check the run conclusion, exact head SHA and required-check list. The classifier returns `NO_EXECUTED_STEPS` (non-zero CLI exit) for a successful-looking run whose jobs were all skipped or whose jobs reported no steps. Only actual step records count as executed workflow evidence; even a successful step list is not a substitute for checking the required job names and project assertions.

The repository owner must still inspect **Settings → Actions → General**, hosted-runner entitlement, Actions billing/spending caps and failure annotations in the GitHub UI. The script cannot change those settings, enable runners, bypass branch controls or repair jobs. Keep manual merge holds until required exact-head checks **actually execute**.

---

## 2. CI — gate job

The gate uses `ubuntu-latest`, Node **24** and pnpm **10.33.0**.

| Step | Command / action | Purpose |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | Reproducible workspace dependency install |
| Conditional Expo SDK checks | `expo-doctor`, `expo install --check`, Android export and iOS prebuild | Runs only for `chore/expo-sdk58-upgrade-*` PRs |
| Full gate | `pnpm verify` | Typecheck, lint, unit tests, builds, workspace checks, API contract and documentation checks |
| Artifacts | Upload test / coverage summaries | Diagnostic evidence even when the gate fails |

## 3. CI — integration job

The integration job runs **in parallel** with the gate and Docker jobs; it does not declare `needs: gate`. It provisions:

| Service | Image | Port mapping |
| --- | --- | --- |
| PostgreSQL 17 | `postgres:17` | 5434→5432 |
| Redis 7 for smoke | `redis:7-alpine` | 6379 |
| Redis 7 for the guarded integration suite | `redis:7-alpine` | 6380→6379 |

The job builds workspace packages, initializes the CI database from baseline migrations,
validates the chain, deploys pending migrations, checks schema parity and seeds synthetic data.
The smoke server and Vitest suite use separate monolith processes, databases and Redis instances.
After integration coverage, it starts the WebSocket gateway, builds `@faltu/utils` and runs
`pnpm demo:cod` and `pnpm ws:smoke`. Record the Android suite separately.

The separate `required` job has `needs` on gate, integration, Docker and the optional Expo matrix. It succeeds only when the applicable upstream jobs succeed. Verify current branch protection settings before relying on enforcement of this aggregate.

## 4. Build and deployment boundary

The `docker` job in [CI](../.github/workflows/ci.yml) builds both images locally on the runner. It does not push them.

The [manual publisher](../.github/workflows/ghcr-publish.yml) uses the `production` environment. Its publish job runs only when `confirm` equals `publish`. It builds and pushes `ghcr.io/<repository>/monolith:<github.sha>` and `ghcr.io/<repository>/ws-gateway:<github.sha>` to GitHub Container Registry (GHCR), using `github.sha` from the selected ref.

A successful publish records registry artifacts. Deployment requires a separate approved operator action and runtime smoke checks. The repository has no `deploy.yml` workflow. Do not describe the current workflow as continuous deployment.

[Security](../.github/workflows/security.yml) builds its own local images, generates runtime SBOMs and scans for critical vulnerabilities. Verify published image digests separately.

## 5. Local parity commands

```bash
pnpm verify   # typecheck + test + lint + build + contract + docs
pnpm test:integration
pnpm eco dev  # local runtime via project scripts
```

## 6. Secrets & credentials

| Secret | Used for |
| --- | --- |
| `GITHUB_TOKEN` | The manual GHCR job uses `packages: write` to publish both images. |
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
| GHCR push denied | Check the publish job’s registry login and package permissions. |

## 10. Roadmap (Planned)

- Staging environment + promote to prod
- Additional image tags beyond git SHA (semver/latest)
- OIDC to cloud without long-lived keys
- Canary / blue-green

## 11. References

- [CONTAINER_ARCHITECTURE.md](./CONTAINER_ARCHITECTURE.md)
- [TEST_CATALOG.md](./TEST_CATALOG.md)
- [CONTRIBUTING.md](./CONTRIBUTING.md)


## 12. Runner allocation incident — 2026-11-15

The November incident affected runner allocation. Diagnose subsequent failures from their own job steps.

- CI run [43689716832](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43689716832) for PR #237: gate, integration and Docker jobs report `runner_id=0`, empty runner names and zero steps; required result also has zero steps.
- Mobile CI run [43690310548](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43690310548) for PR #236: all 18 applicable matrix jobs report `runner_id=0`, empty runner names and zero steps.
- No `pnpm`, TypeScript, Prisma, Docker or Android command ran in those jobs.

Owner checks:
1. Repository Settings → Actions → General: confirm Actions are enabled and permitted.
2. Check account-level hosted-runner availability, billing/spending limits, concurrency limits and any scheduler annotations in the GitHub UI.
3. Re-run the minimal CI and a current PR head after the setting/entitlement issue is resolved.
4. Only consider the gate restored after at least one current-head run has a real runner assignment, step logs and successful required jobs.

Do not change workflow semantics to convert scheduler failures into success. The GitHub connector cannot inspect account billing/hosted-runner entitlement or modify those account settings.
