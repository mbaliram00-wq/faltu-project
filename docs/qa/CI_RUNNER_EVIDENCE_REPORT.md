# CI Runner and Exact-Head Verification Evidence

**Status:** Partial

Date: 2026-11-23  
Repository: `mbaliram00-wq/faltu-project`  
Issue: #54 (CI: GitHub Actions gate fails before runner allocation)  
Related governance issue: #154 (protect `master`)

## Summary

GitHub-hosted runner allocation remains an account/repository infrastructure blocker. Representative CI, Mobile CI and Security jobs for multiple unrelated PR heads complete in seconds with `runner_id: 0`, empty `runner_name`, `steps: []`, and no downloadable logs (`BlobNotFound`). A minimal one-step smoke workflow reproduced the same failure, so this is not a source-code, test, or workflow-syntax failure.

Repository-side changes in this branch make the intended toolchain explicit (`Node 24`, `pnpm 10.33.0`, frozen lockfile), prevent ESLint heap exhaustion from local worktree copies, and remove a lint error in order repository code. They do not weaken any security control or required check.

## Classification

| Area | Classification | Evidence |
| --- | --- | --- |
| GitHub Actions job allocation | Infrastructure / account policy | `runner_id: 0`, empty `runner_name`, `steps: []`, 3–5 second job duration, `BlobNotFound` logs |
| Workflow YAML syntax | Not a defect | Minimal smoke workflow with one `run` step also failed with zero steps |
| Source tests | Not established by GitHub | No checkout/install/test command executed on GitHub |
| Security scans | Not established by GitHub | Dependency audit, container scan and secret scan all zero-step |

## Representative GitHub evidence

| PR | Head | Workflow | Run | Representative job | Job ID | Steps |
| --- | --- | --- | --- | --- | ---: | ---: |
| #307 | `c44d3e3ee6cd101539f0ab626d65e06c0e03d5ac` | CI | 45126198864 | gate (24) | 137530984050 | 0 |
| #322 | `49110256031a94d9784d0793762d822d9ecbceab` | CI | 45125080948 | gate (24) | n/a | 0 |
| #319 | `cf66f0f91e302ed1b9ec449c39e51a9c32dd0544` | CI | 45121908893 | gate (24) | 137521118458 | 0 |
| #320 | `fd1864b1b29bd0fcffe8d620fa368c6b321283a1` | CI | 45123300179 | gate (24) | 137521812287 | 0 |
| #304 | `7dd36da8373e9f89100af77d2f2ee27db3f2aa66` | CI | 45032933687 | integration | n/a | 0 |
| Smoke | n/a | CI Smoke | 45128701797 | smoke | n/a | 0 |

All sampled Mobile CI and Security jobs for these PRs also report `runner_id: 0` and zero steps.

## Local verification (Node 24 / pnpm 10.33.0)

Command environment:

- Node: `v24.18.0`
- pnpm: `10.33.0`
- Working directory: `/home/bali/bali/faltu-project`

Results:

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Success; lockfile up to date |
| `pnpm build:packages` | Success |
| `pnpm typecheck` | Success (`tsc --noEmit`) |
| `pnpm lint` | Success with 0 errors and 301 warnings |
| `pnpm test` | 3825 passed, 80 failed, 1 skipped (388 test files) |
| `pnpm verify` | Exit code 1 due to failing unit tests; no zero-step condition |

The 80 unit-test failures are pre-existing source-contract failures on the tested revision and are not caused by the CI-runner changes in this branch. They must be fixed or explicitly triaged before any PR can be marked green.

## Repository-side changes

- `.github/workflows/ci.yml`, `mobile-ci.yml`, `security.yml`, `android-apk-build.yml`, `e2e-mobile.yml`: pin `pnpm/action-setup` to `version: 10.33.0`.
- `eslint.config.js`: ignore local worktree copies, matching Vitest exclusions, to prevent lint heap exhaustion.
- `packages/modules/order/src/repository.ts`: use `T[]` generic syntax for Prisma `$queryRaw`, satisfying the lint rule.

No check was disabled, no security control was weakened, and no test was altered to force a pass.

## Owner-only actions required

1. Inspect repository Actions settings:
   - `Settings -> Actions -> General`
   - Confirm Actions are enabled and the intended actions are allowed.
   - Confirm workflow permissions and approval settings for first-time contributors.
2. Inspect account/organization billing and usage:
   - `Settings -> Billing and plans -> Plans and usage`
   - Check GitHub Actions minutes for private repositories.
   - Add or update a payment method if required.
   - Raise the Actions spending limit if it is set to `$0` or exhausted.
3. Inspect failed-job annotations in the GitHub UI for a zero-step job; the annotation text identifies the exact billing/policy cause.
4. Run a minimal hosted-runner workflow after the above changes. Do not rerun the full gate until one job reports a non-zero `runner_id`, at least one executed step, and downloadable logs.
5. Then rerun exact-head CI, Mobile CI and Security for the draft PRs.

## Branch protection (#154)

Branch protection and rulesets are unavailable for this private repository on the current plan (`HTTP 403: Upgrade to GitHub Pro or make this repository public`). Recommended enforcement once a runner-backed check exists:

- Require pull requests to `master`; disallow direct pushes and branch deletion.
- Require at least one approval for non-owner changes and resolved conversations.
- Disable force pushes and routine bypasses.
- Require the aggregate CI result only after a real runner reports the exact status-check context; do not guess context names.
- Require the Expo SDK 58 Android job on PRs that change SDK/native app configuration; keep it conditional otherwise.
- Document any emergency owner bypass.

## Issue #54 status

Open. The repository-side smoke test confirms the blocker is outside repository source control. Keep #54 open until a runner-backed exact-head gate executes with nonempty steps and logs.
