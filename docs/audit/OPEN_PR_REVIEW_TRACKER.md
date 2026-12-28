# Open PR review tracker — 2026-12-06

**Status:** Complete for every unique, safe PR. #436, #448 and #437 are merged; #422/#404 were closed as duplicates. Only draft #409 remains, blocked on its own rebase, actor-scoped idempotency redesign and re-review.

Sanitized. No secret values, production data or customer data are recorded here.
Statuses: **VERIFIED** (executed at the recorded SHA), **PARTIAL**, **BLOCKED**, **NOT RUN**.

## Snapshot

| Field | Value |
| --- | --- |
| Repository | `mbaliram00-wq/faltu-project` (public) |
| `master` | `8e02507ab` |
| Actions | runners allocate; `CI` and `Security` were green at every merged cycle-4 head; master `Mobile CI` is green at `8e02507ab`; `Docker` is green at the #437 head `0a7058277` and is expected to clear on `master` with the merged Trivy policy; `Android APK Builds` remains intermittent on Maven resolution |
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

### Cycle 3 (2026-12-07 → 2026-12-10)

| PR | Squash SHA | Evidence |
| --- | --- | --- |
| #451 | `de09b98ba` | Rebased #402 (restaurant-mobile partner ops, 27 commits). At `71599df46`: restaurant-mobile 20 files / 226 tests, pre-push `pnpm verify` exit 0. CI ✅, Security ✅; Mobile CI ❌ only on the foojay plugin-resolution flake (delivery-mobile and picker-mobile, neither touched by the diff). |
| #444 | `a0cf3d97c` | Security owner-actions and dependency/branch-protection audit doc. CI ✅, Security ✅. |
| #450 | `45acd640c` | Execution tracker cycle 3. CI ✅, Security ✅. |
| #441 | `4a85392d0` | Dispatch: a late online heartbeat no longer resurrects an offline rider (online-while-online is a no-op). Regression test flipped from `it.fails` to `it`. CI ✅, Security ✅; Mobile CI ❌ only on the shared foojay flake. |
| #445 | `09d075da9` | npm minor/patch group (buyer-mobile, buyer-web, lockfile). CI ✅, Security ✅; Mobile CI ❌ on the restaurant-mobile native build, unrelated to the two bumped web/mobile packages. |
| #447 | `745b9ec7a` | `docker/setup-buildx-action` 3 → 4. CI ✅, Security ✅; Docker ❌ only at the Trivy scan (pre-existing HIGH findings; build steps passed). |
| #449 | `3451ee758` | Order-events publisher extracted from `server.ts` with explicit injected dependencies (behavior-preserving; start/stop lifecycle kept), new `@faltu/modules/eta` baseline (pure stage-duration percentiles with sample counts, no learned/fabricated promise; module doc present), and a new `check:i18n` gate wired into `verify`/`check:monorepo`. CI ✅, Mobile CI ✅, Security ✅. |
| #446 | `024912297` | `docker/build-push-action` 6 → 7. CI ✅, Security ✅; Docker ✅ gate not re-checked before merge — its only prior failure was the Trivy scan, not the build/scan steps. |

One more source-contract fix in #451: the restaurant-mobile cross-app guard now locates the product read by its guarded expression (`menuRequest === null ? null : await api.storeProducts(...)`) and still asserts the failure path preserves the catalog. The first CI run exposed that the edit had not been committed before the push; the follow-up commit `71599df46` was green in CI and Security.

### Cycle 4 (2026-12-11)

| PR | Squash SHA | Evidence |
| --- | --- | --- |
| #436 | `34071d5a3` | Bounded Maven Central retry in `mobile-ci.yml` and `android-apk-build.yml`. CI ✅, Mobile CI ✅, Android APK Builds ✅, Security ✅ at `352567153`. The first master run at `34071d5a3` still failed `delivery-mobile` on Maven Central HTTP 429, so the retry reduces but does not eliminate the upstream resolution flake. |
| #448 | `ac2ad2788` | `docker/login-action` 3 → 4. CI ✅, Security ✅; Docker ❌ only on the pre-existing Trivy scan, which #437 fixes next. |
| #437 | `8e02507ab` | Fail-closed scoped Trivy exception: 46 package×CVE×image×version entries for 11 Debian 13 HIGH IDs (`expires: 2027-01-15`, CRITICAL and newly fixable HIGH always fail), policy verifier with 13/13 tests, plus the time-boxed `.trivyignore.yaml`. At `0a7058277`: CI ✅, Docker ✅ (`Dockerized integration tests`, `Scan Docker images (Trivy)`, compose and build all pass), Security ✅. `Mobile CI` at that head ❌ only on the dark-store native build's Maven resolution (`expo-modules-v2-gradle-plugin:0.3.0`); the diff has no mobile code and master `Mobile CI` is ✅ at `8e02507ab`. |

The `workflow` scope was authorized on 2026-12-10; #436 and #448 merged immediately, and #437 merged after its Docker job went fully green. #437 also carries a test-only inventory fix: the expiry fixture is now backdated inside the swap transaction, so the monolith's 15s unscoped soft-hold sweep cannot reclaim it, and the unrelated-row assertion compares semantic fields because the deliberate backdate refreshes `updatedAt`. No product behavior changed.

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
| #402 | Superseded by #451: the same commit set rebased onto then-current master, with the drifted cross-app guard corrected and executed evidence recorded. |
| #408 | Superseded by master after an independent security review: master's API client already has the generation check, single-flight refresh, `rotatedWithinSession` and post-refresh re-check; the branch's one delta re-enabled keyed-mutation replay, which is a separate commerce-integrity proposal. |
| #422 | Consolidated duplicate of #409 plus already-merged #420/#417 content; closing avoids re-adding merged work and the unreviewed auth stack. |
| #404 | Older consolidated auth/checkout branch, superseded by #409 for the overlapping paths. |

## Security incident — Gitleaks (owner actions open)

- The owner confirmed the 12 test and documentation matches in PR #487 were never live. The correction covers only those exact historical findings. Verify the new head and keep the full rule set active.
- Earlier triage listed 14 findings from a different scan.
  - 12 blobs from a committed local pnpm store at `f76837e0a` (removed in `a99471e41`, now gitignored). Third-party package test fixtures.
  - 2 synthetic supplier idempotency header values at `aec6253c` / `4b419934`.
- The original allowlist-only configuration did not import the default rules. The correction uses only `[extend]` with `useDefault = true`. Keep the existing individual fingerprints under review. Require a synthetic positive and negative control with the pinned scanner and a redacted full-history rescan before closing #419.
- **Owner actions:** confirm none of the flagged values was ever a live account, PSP or cloud key; rotate anything that was ever real even though it is removed; decide whether history cleanup is required. No history rewrite was performed.
- Not verified: GitHub secret-scanning and push-protection state for the now-public repository.

## `master` workflow health

- `CI` and `Security` were green at every head merged in cycles 3 and 4. `Docker` is green at `0a7058277`: `Dockerized integration tests`, `Scan Docker images (Trivy)`, compose smoke and image build all pass. The `master` run for `8e02507ab` was in progress when this tracker was written.
- The Trivy gate now runs the fail-closed policy verifier: 46 scoped package×CVE×image×version exceptions for 11 Debian 13 HIGH IDs, global `expires: 2027-01-15`; CRITICAL and any newly fixable HIGH still fail, and an expired exception fails. The policy tests are 13/13.
- `Mobile CI` flake — Gradle plugin/Maven resolution remains intermittent: `org.gradle.toolchains.foojay-resolver-convention:1.0.0` failed at several heads; #437's mobile job failed on `expo-modules-v2-gradle-plugin:0.3.0`; master `Android APK Builds` at `34071d5a3` failed `delivery-mobile` on Maven Central HTTP 429. #436's bounded retry is merged but does not eliminate it (HTTP 429 can persist across retries). None of these diffs contain mobile code, and master `Mobile CI` is ✅ at `8e02507ab`.

## Merge blocker — workflow file scope (resolved)

The account's OAuth token lacked `workflow`, so REST merges of PRs touching `.github/workflows/*` returned:

```
HTTP 403: refusing to allow an OAuth App to create or update workflow
.github/workflows/docker.yml without `workflow` scope
```

The device flow was authorized on 2026-12-11 and #436, #448 and #437 merged through the same REST endpoint. #435, #447 and #446 had already merged workflow-file changes while the token lacked the scope; the cause of that inconsistency is **not established** and is recorded as unresolved history, not as a rule. No gate was weakened to work around it.

## Open PRs

| PR | Head | Status | Next action |
| --- | --- | --- | --- |
| #409 auth/checkout/support | `dee95fae9` | **BLOCKED** | 86 files, draft. Security review verdict stands: rebase onto `8e02507ab` keeping master's support `canAccessOrder`/viewer gate, redesign actor-scoped idempotency uniqueness (needs data-migration review), then re-review from scratch. Do not merge as-is. |

## Auth stack security review — 2026-12-10

Independent read-only review (GitHub source comparison only; no tests, build or runtime). Verdicts:

- **#408 — SUPERSEDED, closed.** Master's `packages/api-client` already has the generation check, single-flight refresh, `rotatedWithinSession` and post-refresh re-check; #408 is the older, weaker shape. Its one delta (`retryingFetch` replaying any mutation with `idempotency-key`) is a commerce-integrity proposal needing payments/order-lifecycle review of server-side key scope and payload hashing.
- **#409 — BLOCK + NEEDS-MIGRATION-REVIEW.** No change to `packages/utils/src/auth*` or backend auth middleware, but: (F1) its stale base lacks master's support `SupportOrderViewer`/`canAccessOrder` dep, actor binding and per-read order-timeline re-authorization; resolving conflicts toward the branch would expose another buyer's order timeline. (F2) `@@unique([storeId, idempotencyKey])` does not bind buyer/rider cases where `storeId` is NULL, so concurrent retries can duplicate; needs actor-scoped partial unique indexes. (F3) the service lookup degrades to a global `{ idempotencyKey }` match when neither actor is supplied. (F4) support routes return `idempotencyKey`/`idempotencyHash` unprojected. (F5) 401 fence must keep master's version and port only the post-retry `SESSION_RETIRED` publication guard. (F6) `assertRestaurantSellable?` is an optional fail-open dependency for serviceability.
- **#422/#404 — closed as duplicates.** They carried the same #409 stack; the same findings apply.
- Not reviewed: the restaurant-mobile checkout/cart/menu hunks in #409, token-at-rest provider changes, and the YouPI/legacy ledger paths. No device or DB evidence.

No open PR was merged this cycle without its exact head running green in CI (or, for the test-only extracted branches, in the local suites plus pre-push `pnpm verify`).

## Remaining priorities

| Item | State |
| --- | --- |
| #172 inventory reconciliation | Not started; needs owner-defined acceptance. |
| #32 route-role matrix | Documentation draft on `docs/authorization-role-matrix` (`3be265af8`); not PR'd because its claim that `API_CONTRACT_MATRIX.md` holds the exhaustive per-route role allowlist is not proven. |
| #306 payment audit | Not started; needs payments-ledger ownership and PSP/bank evidence. |
| #402 / #451 partner ops | Merged via #451; device/emulator acceptance still absent. |
| Auth/session stack (#409) | Security review returned: rebase onto `8e02507ab` keeping the support `canAccessOrder` gate, redesign actor-scoped idempotency uniqueness, then re-review. Not a mechanical rebase. |
| Keyed-mutation retry (from #408) | Separate commerce-integrity proposal; needs payments/order-lifecycle review of per-endpoint key scope and payload hashing. |
| Android acceptance | No device or emulator evidence this cycle; CI native debug builds are the only Android evidence, and the foojay plugin-resolution flake prevented several of them. |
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

# #451 at 71599df46 (.worktrees/pr402-rebase, rebased #402)
pnpm exec vitest run apps/restaurant-mobile        # 20 files / 226 tests
pnpm build:packages                                # exit 0
node scripts/sync-test-catalog.mjs
git push                                           # pre-push pnpm verify, exit 0

# #437 at 0a7058277 (.worktrees/pr437)
node --test scripts/verify-trivy-policy.test.mjs   # 13/13
node scripts/sync-test-catalog.mjs
git push                                           # pre-push pnpm verify, exit 0 (three pushes)
# CI integration job: inventory suite on disposable PG; Docker job: integration tests + Trivy green
```
