# Open PR review tracker — 2026-12-06

**Status:** Partial — the merged set was verified at its exact heads; the seven remaining open PRs are either blocked on token scope, or stale/duplicated stacked drafts that were not merged wholesale.

Sanitized. No secret values, production data or customer data are recorded here.
Statuses: **VERIFIED** (executed at the recorded SHA), **PARTIAL**, **BLOCKED**, **NOT RUN**.

## Snapshot

| Field | Value |
| --- | --- |
| Repository | `mbaliram00-wq/faltu-project` (public) |
| `master` | `b9fe5143c` |
| Actions | runners allocate; `CI` and `Security` are green on `master`; `Docker` and `Android APK Builds` green on the two pending CI PRs (#437, #436) |
| Branch protection / rulesets | unavailable to this account (HTTP 403); required checks are not enforced server-side |
| Approving reviews | none recorded on any PR; independent QA/security notes are in the PR bodies |

## Merged this cycle

| PR | Squash SHA | Evidence |
| --- | --- | --- |
| #430 | `1b14d29d0` | CI ✅, Security ✅ (Gitleaks allowlist), Mobile CI ✅. Support 50/50 unit, 10/10 guarded integration; independent security review APPROVE. |
| #415 | `d5e4f43f4` | CI ✅, Mobile CI ✅, Security ✅. Vite 8.4.1 in the seven web apps plus lockfile; the full gate builds all of them. |
| #429 | `0d3fb3ed2` | CI ✅ (gate, integration, image builds), Security ✅. At head `13333df06`: inventory 78/78 unit and 57/57 guarded integration on disposable Postgres 17 + Redis 7 (DB created, seeded, dropped by the harness). Independent security review APPROVE WITH RESIDUAL RISK. |
| #434 | `af6f4df71` | CI ✅, Security ✅. Cart 127/127 (4 new recovery tests), pre-push `pnpm verify` exit 0 at `e85910f13`. Mobile CI red only on the Gradle plugin-resolution flake below; the change is backend-only. |

### Cycle 2 (same day)

| PR | Squash SHA | Evidence |
| --- | --- | --- |
| #414 | `8980c153d` | `@vitejs/plugin-react` 6.3.1 after Vite 8. CI ✅, Mobile CI ✅, Security ✅. |
| #435 | `75b837889` | Actions minor/patch group (6 workflow files); CI ✅, Mobile CI ✅, Security ✅, Docker ❌ only on the pre-existing Trivy findings. |
| #438 | `81779c7e9` | This tracker's refresh. CI ✅, Security ✅. |
| #439 | `7fb85b37d` | Tracker correction recording #434. CI ✅, Security ✅. |
| #417 | `0aa91414a` | Buyer order list now routes to the dedicated tracking screen and no longer renders a fabricated `~30 min` ETA. At `ee63cb076`: buyer-mobile 95 files / 655 tests, build exit 0, pre-push `pnpm verify` exit 0. CI ✅, Mobile CI ✅, Security ✅. |
| #440 | `cbc457162` | Extracted #420 (prepaid tender guard) off the #409 stack. 7/7 unit, 11/11 guarded integration on disposable Postgres 17 + Redis 7, pre-push verify exit 0 at `19fb2d633`. CI ✅, Mobile CI ✅, Security ✅. |
| #433 | `7fb9df379` | 24 minor/patch bumps. Fixed the React alignment the bot missed: `react`/`react-dom` 19.3.1 across the five mobile apps + root overrides, and `buyer-web` moved off `react-dom` 18.3.1. CI ✅, Mobile CI ✅, Security ✅; pre-push verify exit 0 at `d59caf1a8`. |
| #410 | `abeb76c5c` | Restaurant web: coalesced background refresh, scope-fenced reads, payee-owned statements, bounded earnings charts, kitchen-board scroll. At `3ec422033`: restaurant-web 89/89, cross-app 14 files / 94 tests, build exit 0. CI ✅, Security ✅; Mobile CI ❌ only on the foojay flake. |
| #411 | `b9fe5143c` | Buyer web: add-on revalidation and serviceability recheck before the cart write, honest outlet delivery/ETA state, localized recovery copy. At `48c10beaf`: buyer-web 36 files / 154 tests, build exit 0, pre-push verify exit 0. CI ✅, Security ✅. |

Two source-contract assertions were updated with the code, not weakened:
`HomePage.catalog-bound` now follows `requestedStoreId` (and still asserts the assignment from `selectedStoreId`), and `checkout-address-gate` now slices to the current `/** One first-add workflow` marker. The restaurant-mobile cross-app guard now asserts the current finance copy (`Account-wide weekly statements`, `Net payable is not proof of bank credit`) instead of the removed `Settlement summary` label.

#429 was opened with "DO NOT MERGE" in the title pending real-DB evidence. That evidence was executed before merging; the residual risks are recorded below.

### #429 residual risks (accepted, not blockers)

- R1: `admin` is accepted by `canManageStore` without re-reading the account row. Pre-existing on every inventory route; a revoked admin session keeps authority until expiry.
- R2: `StockOperation` has no `actorId`; journal tenant scoping is a property of the server-built key string.
- R3: a naked `PENDING` claim written by the old code (24h TTL) that never committed can 409 for its remaining TTL. Clients can mint a new key.
- R4/R5/R6: empty-`sub` session namespace (not shown reachable), replay bodies may be fresh rather than byte-identical, and a same-key/different-body retry returns the journal's `409` code instead of the cached-path code.

## Closed as superseded

| PR | Reason |
| --- | --- |
| #425 | All content squash-merged via #430; `git diff 79bbab929 origin/master` shows no unique implementation. |
| #424 | Stale Docker snapshot superseded by #425 → master; missing ~19k lines of current master. |
| #432 | Conflicted 100-commit integration branch. #430 merged; #426 now has its own focused PR (#434). A conflicted PR has no merge ref, so GitHub runs no CI on it. |
| #413 | `react-dom@19.3.1` requires `react@^19.3.1`; its branch conflated that with unrelated changes. The alignment was done directly in #433. |
| #416 | Superseded by #435; Dependabot closed it itself. |
| #431 | Superseded by #433, which is the regenerated minor/patch group with the React alignment fixed. |
| #420 | Stacked on the #409 consolidated branch, so a merge would have carried 88 unrelated files. Its three test commits were extracted to #440 and merged. |

## Security incident — Gitleaks (owner actions open)

- 14 findings, no live credential in current source. Values were never printed, committed or shared.
  - 12 blobs from a committed local pnpm store at `f76837e0a` (removed in `a99471e41`, now gitignored). Third-party package test fixtures.
  - 2 synthetic supplier idempotency header values at `aec6253c` / `4b419934`.
- Suppression is narrow: exact fingerprints in `.gitleaksignore` plus a path/regex allowlist in `.gitleaks.toml`, passed explicitly with `--config` in `security.yml`. Default rules and all other findings stay active; the scanner was not disabled.
- **Owner actions:** confirm none of the flagged values was ever a live account, PSP or cloud key; rotate anything that was ever real even though it is removed; decide whether history cleanup is required. No history rewrite was performed.
- Not verified: GitHub secret-scanning and push-protection state for the now-public repository.

## `master` workflow health

- `CI` ✅ and `Security` ✅ at `abeb76c5c`; the `b9fe5143c` run was still in progress when this tracker was written. Both #410 (`3ec422033`) and #411 (`48c10beaf`) heads were green in CI and Security before merge.
- `Docker` ❌ on `master` pending #437. The Trivy image scan fails on unfixed Debian HIGH advisories (CVE-2026-76642, util-linux). #437 adds a time-boxed `.trivyignore.yaml` scoped to those HIGH ids (`expired_at: 2027-01-15`); CRITICAL still fails, and its Docker job is ✅ at `b49cec943`.
- `Mobile CI` flake — `org.gradle.toolchains.foojay-resolver-convention:1.0.0` failed to resolve in Gradle builds (`buyer-mobile` and `picker-mobile`) at several heads. It is Maven/plugin-portal resolution, not the diff; #436 adds a bounded retry and its `Mobile CI` + `Android APK Builds` are ✅ at `352567153`.

## Merge blocker — workflow file scope

#436 and #437 are green, non-draft and mergeable, but every merge path available to this token fails while the PR updates `.github/workflows/*`:

```
HTTP 403: refusing to allow an OAuth App to create or update workflow
.github/workflows/docker.yml without `workflow` scope
```

`gh pr merge` is also not enabled for this account (use the REST merge endpoint), and branch protection/rulesets return 403. Unblock with `gh auth refresh -s workflow` (interactive device flow) or merge both in the GitHub UI. No gate was weakened to avoid this.

## Open PRs

| PR | Head | Status | Next action |
| --- | --- | --- | --- |
| #437 Docker Trivy exception | `b49cec943` | **BLOCKED** | Green: CI ✅, Docker ✅, Security ✅. Time-boxed HIGH-only ignore with `expired_at: 2027-01-15`; CRITICAL still fails. Merge needs `workflow` scope (403 above). |
| #436 Gradle Maven retry | `352567153` | **BLOCKED** | Green: CI ✅, Mobile CI ✅, Android APK Builds ✅, Security ✅. Bounded retry for plugin/Maven resolution. Merge needs `workflow` scope (403 above). |
| #422 consolidated candidate | `692bdadb6` | **BLOCKED** | 100 files. Contains #409 + the already-merged #420/#417 content. Merging it wholesale would re-add merged work plus the unreviewed auth/session stack. Do not merge; the extracted slices landed in #440/#417. |
| #409 auth/checkout/support | `dee95fae9` | **BLOCKED** | 86 files of session isolation, auth retry binding, checkout and support-case idempotency. Untouched by this cycle. Needs a fresh security review and a split by domain before any merge; auth/session and schema changes are approval-gated. |
| #408 auth retry binding | `93a030ef0` | **BLOCKED** | 9 files, draft. Subset of the #409 stack; keep open only as the reviewable auth-retry slice. Requires security review before extraction. |
| #404 checkout/auth stack | `987cc70ec` | **BLOCKED** | 38 files, draft. Older consolidated branch superseded by #409/#422 for the overlapping paths; do not merge. |
| #402 restaurant partner ops | `304044a5d` | **PARTIAL** | 12 files, all under `apps/restaurant-mobile` (+1032/−~280). Unique work, no backend/schema/contract changes, but drafted "DO NOT MERGE". Next: rebase on `b9fe5143c`, run the restaurant-mobile suite, review the UX diff, then re-title and merge if green. |

No open PR was merged this cycle without its exact head running green in CI (or, for the test-only extracted branches, in the local suites plus pre-push `pnpm verify`).

## Remaining priorities

| Item | State |
| --- | --- |
| #172 inventory reconciliation | Not started; needs owner-defined acceptance. |
| #32 route-role matrix | Documentation draft on `docs/authorization-role-matrix` (`3be265af8`); not PR'd because its claim that `API_CONTRACT_MATRIX.md` holds the exhaustive per-route role allowlist is not proven. |
| #306 payment audit | Not started; needs payments-ledger ownership and PSP/bank evidence. |
| #402 partner ops | Rebase + restaurant-mobile suite + UX review, then merge or close with reasons. |
| Auth/session stack (#408/#409/#422/#404) | Needs a security review and a per-domain split; several files touch session primitives, which are approval-gated. Not a mechanical rebase. |
| Android acceptance | No device or emulator evidence in this cycle; CI native debug builds are the only Android evidence. |
| Gitleaks owner actions | See the incident section; revocation/rotation decision remains with the owner. |

## Verification commands used

```bash
# #429 at 13333df06, disposable services
DATABASE_URL=postgresql://faltu:werpassword@localhost:5434/faltudb \
TEST_DATABASE_URL=postgresql://faltu:werpassword@localhost:5434/faltudb_integration_test \
TEST_REDIS_URL=redis://127.0.0.1:6380/0 REDIS_URL=redis://127.0.0.1:6379/0 \
pnpm exec vitest run --config vitest.integration.ts packages/modules/inventory
# 3 files, 57 tests passed; disposable DB dropped

# #434 at e85910f13
pnpm exec vitest run packages/modules/cart        # 127/127
git push                                          # pre-push pnpm verify, exit 0

# #417 at ee63cb076 (buyer-mobile in .worktrees/pr417)
pnpm --filter @faltu/buyer-mobile test             # 95 files / 655 tests
pnpm build                                         # exit 0
node scripts/sync-test-catalog.mjs                 # stale catalog blocks the pre-push hook
git push                                           # pre-push pnpm verify, exit 0

# #440 at 19fb2d633 (.worktrees/pr420x)
pnpm exec vitest run packages/modules/order/src/routes.create-policy.test.ts   # 7/7
TEST_DATABASE_URL=postgresql://faltu:werpassword@localhost:5434/faltudb_integration_test \
TEST_REDIS_URL=redis://127.0.0.1:6380/0 \
  pnpm exec vitest run --config vitest.integration.ts apps/backend/monolith/src/lifecycle.integration.test.ts  # 11/11

# #410 at 3ec422033 (.worktrees/pr410)
pnpm exec vitest run apps/restaurant-web apps/restaurant-mobile/src/partner-ux-regression.test.ts  # 94/94
pnpm --filter @faltu/restaurant-web build          # exit 0

# #411 at 48c10beaf (.worktrees/pr411)
pnpm exec vitest run apps/buyer-web                # 36 files / 154 tests
pnpm --filter @faltu/buyer-web build               # exit 0
git push                                           # pre-push pnpm verify, exit 0
```
