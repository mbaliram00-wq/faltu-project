# Execution tracker — 2026-12-06 (Faltu Lead)

**Status:** Partial — independent verification recorded per item; merges require owner approval (profile denies `gh pr merge *`).

Sanitized: no secrets, production data or customer data.

## Snapshot

| Field | Value |
| --- | --- |
| Repository | `mbaliram00-wq/faltu-project` |
| `origin/master` (2026-12-08) | `eb7ee7cbd` |
| Architecture/product branch | `integration/arch-product-20261207` @ `eb7ee7cbd` + uncommitted worktree changes |
| Branch protection | none (HTTP 404) — #154 still owner/admin action |
| Node / pnpm | 26.14.0 / 10.33.0 |
| CI gate | `pnpm verify` (remote and pre-push) |

## Dependency-ordered priorities

| # | Priority | Issue | Owner | Branch / SHA | Changed paths | Evidence | Blocker | Rollback | Status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Security CI | — | faltu-lead | `security/trivy-unfixed-high-exception` / `0d3f3300` | `.trivyignore.yaml`, `scripts/trivy-exception-allowlist.json`, `.github/workflows/docker.yml` | CI run `47738977947` succeeded; 46 scoped exceptions, 0 CRITICAL, expiry 2027-01-15; policy tests 13/13 | PR rollup still shows stale failures from earlier run `47738977940`; owner merge | revert PR #437 | VERIFIED (rollup stale) |
| 2 | Android CI reliability | — | faltu-lead | `fix/ci-gradle-maven-retry` / `35256715` | `.github/workflows/android-apk-build.yml`, `mobile-ci.yml` | PR #436 CLEAN 18/18 | owner merge | revert PR #436 | VERIFIED |
| 3 | Dependency hygiene | #396 | backend-data-engineer | merged | `package.json`×12, `pnpm-lock.yaml` | PR #433 merged | — | revert #433 | VERIFIED |
| 4 | Rider heartbeat race | #399 | dispatch-routing-engineer | `fix/399-rider-heartbeat-resurrection` / `cf017578` | `packages/modules/dispatch/src/availability.ts`, `availability.test.ts` | dispatch tests 241 pass; PR #441 CI effectively green; rollup 17 ok / 1 fail from transient delivery-mobile Android job on base workflow | owner merge | revert PR #441 | VERIFIED (1 transient CI fail) |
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
| 21 | City provisioning | #228 | product-architect → backend-data-engineer | — | `packages/modules/config/src/defaults.ts`, `city-launch.ts` | Only `CityLaunchDraft` exists: DRAFT-only, `publishAllowed: false`; `getCity` resolves hard-coded defaults (Gurgaon/Bengaluru) + Redis overlay | Needs PG city registry/architecture decision, migration approval and real Bihar launch inputs (city, outlets, coords, hours, fees, SLA, capacity). Do not repurpose the draft table | revert on approval | BLOCKED |
| 22 | Admin moderation time bound | #222 | backend-data-engineer | — | moderation routes | needs implementation | — | — | NOT RUN |
| 23 | Localization | #200 | localization-accessibility-reviewer | `integration/arch-product-20261207` / PR #449 | `apps/buyer-mobile/src/i18n/account.ts`, `scripts/check-i18n-coverage.mjs`, `package.json` | Added real missing key `settings.retry` (en/hi/bho); new `check:i18n` gate: 817 keys × en/hi/bho, 934 literal calls, 57 dynamic calls skipped → exit 0; `account.test.ts` 5/5 | Native-speaker Bhojpuri/Maithili/Urdu quality, text-scaling and RTL checks NOT RUN; Maithili/Urdu catalogs still absent | remove `check:i18n` wiring + key | PARTIAL |
| 24 | ESLint expansion | #208 | backend-data-engineer | `integration/arch-product-20261207` / PR #449 | `eslint.config.js`, `apps/supplier-web/src/replenishment-guards.ts` | Blanket `apps/*-web/**` ignore replaced with explicit pending-app list; `supplier-web` + `manager-web` now linted, focused eslint exit 0 | buyer-web baseline still 49 errors/53 warnings; admin-web, dark-store-web, restaurant-web, support-web and backend/mobile files remain excluded | restore previous ignore block | PARTIAL |
| 25 | Search honesty | #199 | serviceability-marketplace-engineer | already on `master` | `apps/buyer-mobile/src/utils/searchOutletAvailability.ts`, `SearchScreen.tsx`, `apps/buyer-web/src/components/SearchPage.tsx` + source-contract tests | 6 focused suites, 55/55 tests pass (exact-outlet eligibility, stale-pin fencing, unknown vs unavailable, retry without refetch, Food/Grocery separation) | Device/browser acceptance NOT RUN | no change made | PARTIAL |
| 26 | Composition root simplification | #174 | backend-data-engineer | `integration/arch-product-20261207` / PR #449 | `apps/backend/monolith/src/order-events-publisher.ts` (new), `server.ts`, `order-events-publisher.test.ts` (new) | Order-events outbox publisher extracted with explicit deps + `start`/`stop`/`publishOnce`; `server.ts` −94/+15 lines; publisher test 5/5; `pnpm --filter @faltu/monolith build` exit 0; monolith lint clean | CI on PR #449 plus local full `pnpm verify`; not independently reviewed; broader server.ts decomposition not attempted | delete new module, restore inline publisher | PARTIAL |
| 27 | Serviceability calibration | #173 | serviceability-marketplace-engineer | `integration/arch-product-20261207` / PR #449 | `packages/modules/eta/src/baseline.ts`, `baseline.test.ts`, `eta/src/index.ts` | Pure derivation: canonical stage durations, first-occurrence semantics, cancellation/failed/re-attempt/return exclusion, p50/p90/p95, per-mode+per-basis ETA accuracy (signed error, MAE, window coverage, stale-fix share); 22/22 eta tests, `tsc -b` exit 0 | No production/backfill measurement run (no production data access); no snapshot pipeline or telemetry added | revert baseline files | PARTIAL |
| 28 | Inventory reconciliation coverage | #172 | commerce-fulfillment-engineer | — | inventory | needs tests | — | — | NOT RUN |
| 29 | Branch protection | #154 | devops-observability | — | GitHub settings | requires repo admin | owner action | — | BLOCKED |

## Commands (2026-12-07/08 architecture + product pass)

Working directory `.worktrees/arch-exec`, branch `integration/arch-product-20261207` off `eb7ee7cbd`.

- `pnpm --filter @faltu/modules/eta test` → 2 files, 22 passed (exit 0)
- `pnpm --filter @faltu/modules/eta exec tsc -b` → exit 0
- `pnpm exec vitest run apps/backend/monolith/src/order-events-publisher.test.ts` → 5 passed (exit 0)
- `pnpm --filter @faltu/monolith build` (`tsc -b`) → exit 0
- `pnpm exec vitest run apps/buyer-mobile/src/i18n/account.test.ts` → 5 passed (exit 0)
- `pnpm check:i18n` → 817 keys × en/hi/bho, 934 literal calls, 57 dynamic skipped (exit 0)
- `pnpm exec eslint apps/supplier-web/src apps/manager-web/src` → exit 0
- `pnpm check:workspace` → module boundaries intact (exit 0)
- `pnpm check:monorepo` → exit 0 (20 agent profiles, 5 skills, 16 migration chains)
- `pnpm typecheck` → exit 0
- `pnpm verify` → first run failed at `lint` (`no-useless-assignment` in the new publisher); fixed; rerun result recorded in the PR description

### First verify failure (recorded)

`apps/backend/monolith/src/order-events-publisher.ts:95` — `let acquired: string | null = null` produced a useless initial assignment. Removed the initializer; TypeScript still proves assignment because the `catch` returns. Focused lint/build/test re-run green.

## Commands (previous 2026-12-06 pass)

- `pnpm --filter @faltu/modules/dispatch test` → 22 files, 241 passed (exit 0)
- `pnpm --filter @faltu/modules/dispatch build` → tsc -b (exit 0)
- `pnpm check:module-boundaries` → pass
- `pnpm install --frozen-lockfile` (fix-399 worktree) → exit 0
- `pnpm build:packages` (fix-399 worktree) → exit 0
- CI run `47668700862` on PR #441 → success, 0 failed

## Open PRs for owner approval (2026-12-08)

| PR | Head | Merge state | Checks | Note |
|---|---|---|---|---|
| #444 | `44c88cba` | CLEAN | 8 ok | security owner actions (#419 #321 #154 #423) |
| #449 | `f323fa4fc` | new | pending | architecture/product pass — #174, #173, #200, #208 |
| #442 | `4fadbdb9` | CLEAN | 8 ok | execution tracker (this file) |
| #436 | `35256715` | CLEAN | 18 ok | Gradle Maven retry |
| #402 | `516f8b1c` | CLEAN | 18 ok | restaurant partner ops — title says DO NOT MERGE |
| #441 | `cf017578` | UNSTABLE | 17 ok / 1 fail | transient delivery-mobile Android job from base workflow |
| #437 | `0d3f3300` | UNSTABLE | 24 ok / 2 fail | latest run `47738977947` green; rollup stale |
| #445 | `067a85b6` | UNSTABLE | 17 ok / 1 fail | dependabot npm minor/patch |
| #446 | `a756c186` | UNSTABLE | 10 ok / 3 fail | dependabot build-push-action 6→7 |
| #447 | `278a629e` | UNSTABLE | 12 ok / 1 fail | dependabot setup-buildx-action 3→4 |
| #448 | `1ccb6190` | UNSTABLE | 12 ok / 1 fail | dependabot login-action 3→4 |
| #422 / #409 / #408 / #404 | — | DIRTY | failing | draft/stale auth+checkout stack; needs security review and a split |

## Merge commands (owner only)

```
gh pr merge 444 --merge
gh pr merge 442 --merge
gh pr merge 436 --merge
gh pr merge 437 --merge
gh pr merge 441 --merge
```

`gh pr merge` is denied to every agent profile; merges are an owner action. PRs touching `.github/workflows/**` also need `workflow` scope (`gh auth refresh -s workflow`).
