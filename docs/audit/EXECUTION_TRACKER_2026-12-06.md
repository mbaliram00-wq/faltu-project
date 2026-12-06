# Execution tracker — 2026-12-06 (Faltu Lead)

**Status:** Partial — independent verification recorded per item; merges require owner approval (profile denies `gh pr merge *`).

Sanitized: no secrets, production data or customer data.

## Snapshot

| Field | Value |
| --- | --- |
| Repository | `mbaliram00-wq/faltu-project` |
| `origin/master` | `b9fe5143` |
| Branch protection | none (HTTP 404) |
| Node / pnpm | 26.14.0 / 10.33.0 |
| CI gate | `pnpm verify` (remote) |

## Dependency-ordered priorities

| # | Priority | Issue | Owner | Branch / SHA | Changed paths | Evidence | Blocker | Rollback | Status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Security CI | — | faltu-lead | `security/trivy-unfixed-high-exception` / `b49cec94` | `.trivyignore.yaml`, `.github/workflows/docker.yml` | Docker run `47640270414` green (both scans) | owner merge | revert PR #437 | VERIFIED |
| 2 | Android CI reliability | — | faltu-lead | `fix/ci-gradle-maven-retry` / `35256715` | `.github/workflows/android-apk-build.yml`, `mobile-ci.yml` | Mobile CI `47641097634` 18/18; APK dispatch `47641966615` 5/5 | owner merge | revert PR #436 | VERIFIED |
| 3 | Dependency hygiene | #396 | backend-data-engineer | `dependabot/.../npm-minor-and-patch-...` / `766479c7` | `package.json`×12, `pnpm-lock.yaml` | gate frozen install + typecheck + tests pass | mergeability recomputing | revert PR #433 | VERIFIED |
| 4 | Rider heartbeat race | #399 | dispatch-routing-engineer | `fix/399-rider-heartbeat-resurrection` / `eaf66832` | `packages/modules/dispatch/src/availability.ts`, `availability.test.ts` | dispatch tests 241 pass; tsc build pass; CI `47668700862` success | owner merge | revert PR #441 | VERIFIED |
| 5 | Support linked-order authz | #427 | support-resolution-engineer | merged `1b14d29d0` (PR #430) | `packages/modules/support/src/service.ts` | `canAccessOrder` enforced at L189/L271 | — | revert #430 | VERIFIED |
| 6 | Inventory idempotency replay | #428 | commerce-fulfillment-engineer | merged `0d3fb3ed2` (PR #429) | `packages/modules/inventory/src/routes.ts` | `canManageStore` before cached replay | — | revert #429 | VERIFIED |
| 7 | Cart idempotency recovery | #426 | backend-data-engineer | merged `af6f4df71` (PR #434) | `packages/modules/cart/src/service.ts` | recover FAILED + stored records | — | revert #434 | VERIFIED |
| 8 | Demo E2E COD alignment | #418 | backend-data-engineer | merged `b9fe5143` | `scripts/demo-cod-e2e.mjs`, CI uses `demo:cod` | CI green | — | revert | VERIFIED |
| 9 | React/Vite bump | #414 | frontend-web-engineer | merged `8980c153` | buyer-web plugin-react | gate+integration+android green | — | revert #414 | VERIFIED |
| 10 | Actions bump | #435 | devops-observability | merged `75b83788` | `.github/workflows/*` | CI green | — | revert #435 | VERIFIED |
| 11 | Gitleaks history triage | #419 | security-reviewer | — | `.gitleaksignore`, `.gitleaks.toml` | gitleaks job green on master | owner rotation decision | — | PARTIAL |
| 12 | Android release signing | #423 | mobile-platform-engineer | — | 5× `build.gradle` release signingConfig | confirmed still uses debug signing | owner keystore + approval | — | BLOCKED |
| 13 | Auth 401 retry binding | #361 | mobile-ux-engineer | draft PR #408 (user WIP) | buyer-mobile auth/apiClient | in progress locally | user's WIP | — | PARTIAL |
| 14 | Checkout cancellation deadline | #397 | order-lifecycle-engineer | — | none found | 0 files reference deadline | needs implementation | — | NOT RUN |
| 15 | Stalled dispatch reconciliation | #369 | dispatch-routing-engineer | `reconcileStalledAssignments` wired at server.ts:3943 | dispatch service + integration test | exists, tested | — | — | VERIFIED |
| 16 | Partial SOFT hold expiry | #363 | commerce-fulfillment-engineer | — | inventory hold code | needs investigation | — | — | NOT RUN |
| 17 | Add-items idempotency | #229 | backend-data-engineer | — | order add-items routes | needs investigation | — | — | NOT RUN |
| 18 | Support case idempotency / private docs | #403 | support-resolution-engineer | — | support service | needs durable idempotency | — | — | NOT RUN |
| 19 | Partner pickup handover | #401 | order-lifecycle-engineer | — | restaurant partner routes | needs implementation | — | — | NOT RUN |
| 20 | YouPI-PG assessment | #306 | payments-ledger-engineer | — | payment module | BLOCKED for production (owner) | owner decision | — | BLOCKED |
| 21 | City provisioning | #228 | backend-data-engineer | — | config/city | needs implementation | — | — | NOT RUN |
| 22 | Admin moderation time bound | #222 | backend-data-engineer | — | moderation routes | needs implementation | — | — | NOT RUN |
| 23 | Localization | #200 | localization-accessibility-reviewer | — | buyer apps | needs audit | — | — | NOT RUN |
| 24 | ESLint expansion | #208 | backend-data-engineer | — | lint config | needs implementation | — | — | NOT RUN |
| 25 | Search honesty | #199 | serviceability-marketplace-engineer | — | catalog/search | needs implementation | — | — | NOT RUN |
| 26 | Composition root simplification | #174 | backend-data-engineer | — | server.ts | needs refactor | — | — | NOT RUN |
| 27 | Serviceability calibration | #173 | serviceability-marketplace-engineer | — | config serviceability | needs calibration data | — | — | NOT RUN |
| 28 | Inventory reconciliation coverage | #172 | commerce-fulfillment-engineer | — | inventory | needs tests | — | — | NOT RUN |
| 29 | Branch protection | #154 | devops-observability | — | GitHub settings | requires admin | owner action | — | BLOCKED |

## Commands (this pass)

- `pnpm --filter @faltu/modules/dispatch test` → 22 files, 241 passed (exit 0)
- `pnpm --filter @faltu/modules/dispatch build` → tsc -b (exit 0)
- `pnpm check:module-boundaries` → pass
- `pnpm install --frozen-lockfile` (fix-399 worktree) → exit 0
- `pnpm build:packages` (fix-399 worktree) → exit 0
- CI run `47668700862` on PR #441 → success, 0 failed

## Open PRs for owner approval

- #437 (Trivy exception) — CLEAN, MERGEABLE, 16/16
- #436 (Gradle retry) — CLEAN, MERGEABLE, 18/18
- #441 (rider heartbeat #399) — CI success
- #433 (dependency bump) — 18/18, mergeability recomputing after rebase
- #422, #409, #408, #404, #402 — draft/stale, not merge candidates

## Merge commands (owner only)

```
gh pr merge 437 --merge
gh pr merge 436 --merge
gh pr merge 441 --merge
gh pr merge 433 --merge
```
