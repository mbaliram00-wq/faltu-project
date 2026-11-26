**Status:** Historical

# Post-Merge Verification and Remaining PR Disposition — 2026-11-26

**Date:** 2026-11-26
**Decision:** PR #353 merged with a passing exact-head manual gate. Master matches the verified revision. #342–#346 and #349 are candidate superseded PRs; #348's database guard is already present on master (see reconciliation below). #351, #352, #338 and the docs/agent PRs need review and reconciliation.
**Base:** `master@047ffb02adeb9a75c930fd5476c0ae4ddfeb93e6`
**Verified head:** `7139d687a930d36a7a845883167901183876e1ae` (tree `1b58afafb80c805ecd8862b0d90906dbb9b6aed4`)
**Merge commit:** `9f8be765c08ef9e860189560902a1f6e431c3e21` (tree `1b58afafb80c805ecd8862b0d90906dbb9b6aed4`)

## Result

`9f8be765c` is a two-parent merge of `047ffb02a` + `7139d687a`, authored by `mbaliram00-wq` at
`2026-11-26T04:03:57Z`. Its tree is byte-identical to the verified head tree. The exact-head gate
therefore applies to what is now on master.

GitHub Actions remained zero-step for this PR (issue #54: no runner allocated). The merge relied on
the `docs/RELEASE_PROCESS.md` §14 interim manual exact-SHA gate, with owner authorization.

## Gate evidence at `7139d687a`

Working directory: `.worktrees/consolidate` (isolated worktree, branch `release/consolidated-20261126`).

| Command | Exit | Evidence |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | lockfile unchanged |
| `pnpm check:monorepo` | 0 | workspace/API/env/docs/migration/agent checks |
| `pnpm build:packages` | 0 | all `@faltu/*` packages |
| `pnpm typecheck` | 0 | root scope |
| `pnpm test --coverage` | 0 | 410 files passed, 1 skipped; 4158 tests passed, 1 skipped; all-files lines 50.78% |
| `pnpm --filter @faltu/buyer-mobile test:tsx` | 0 | 17 files, 145 tests |
| `pnpm check:app-coverage` | 0 | 10 enforced scopes, 6 explicit baseline exemptions |
| `pnpm lint` | 0 | 0 errors, 302 warnings |
| `pnpm build` | 0 | all apps incl. buyer-web, buyer-mobile, delivery-mobile |
| `pnpm test:integration` | 0 | 26 files, 201 tests; disposable `faltudb_test_<epoch>` on `127.0.0.1:5439`, fresh Redis |
| `pnpm verify` | 0 | full aggregate gate |
| `docker build` monolith | 0 | `faltu-monolith:verify-7139d68` |
| `docker build` ws-gateway | 0 | `faltu-ws-gateway:verify-7139d68` |

Integration setup refuses a non-empty Redis, so a fresh container was used; the suite also refuses a
database that is not a distinct, explicitly test-named target (`scripts/test-db-guard.ts`).

## Fixes carried by the merge

1. `apps/buyer-mobile/src/state/SearchContext.test.tsx` — the `useBuyerApi` mock returned a new API
   object per render; `SearchProvider`'s delivery effect depends on `api`, producing an unbounded
   state-update loop and the TSX-gate OOM. The mock is now referentially stable. No assertion changed.
2. `apps/backend/monolith/src/dispatch-assignment-recovery.integration.test.ts` — the recovery sweep
   is global, so an exact global count was order-dependent in the shared integration database. The
   test now asserts `reconciled >= 1` plus the fixture's exact order-version delta.

## Merge forensics

An earlier read reported possible history corruption: local `origin/master` still pointed at
`047ffb02a`, and the locally fetched `9f8be765c` object had one parent and author
`local-merge <merge@local>`. That was a stale remote-tracking ref plus a shallow local object, not a
remote rewrite. `git fetch --no-tags origin +refs/heads/master:refs/remotes/origin/master` corrected
the ref, and the GitHub API confirmed the real commit object. Master was never force-updated; the
`local-merge` commit exists only in the local shallow object store.

## Remaining open PRs

Method: `gh api repos/:owner/:repo/compare/master...<head>` for ahead/behind, then
`git grep -F <distinctive symbol> origin/master -- <file>` on the merged tree. This is a
symbol-and-file spot check, not a byte-identical proof of every line.

### Candidate superseded — closure requires complete patch reconciliation

Distinctive symbols and test files are reported present on master (carried by #350/#347 through #353); complete equivalence is not yet proven.

| PR | Branch | Evidence on `origin/master` |
| --- | --- | --- |
| #342 | `fix/backend-safe-request-observability-20261124` | `request-observability.ts` + test, `resolveCorrelationId`, `requestLogRoute`, `CORRELATION_ID_PATTERN`; `server.ts` imports it |
| #343 | `fix/architecture-worker-recovery-20261124` | `redis-job-lease.ts` + test, `runWithRedisJobLease`, `ADVANCE_ORDER_EVENTS_CURSOR_SCRIPT`, `RELEASE_JOB_LEASE_SCRIPT` |
| #344 | `fix/ws-gateway-input-safety-20261124` | `Array.isArray(msg)` shape guard, `restricted === true` session isolation |
| #345 | `fix/dispatch-atomic-accept-20261124` | `OFFER_TAKEN`, `claim.count !== 1` transactional claim |
| #346 | `fix/checkout-reclaim-intent-20261124` | `payloadHash` fencing, "already used with different checkout details" conflict |
| #349 | `cleanup/ci-diagnostics-and-workspace-docs-20261124` | `hasRecordedSteps` in `scripts/diagnose-actions-run.mjs` |

Close these only after a final per-file diff; the symbol check above is strong but not exhaustive.

### Not in master — keep open, rebase, review

| PR | Branch | What master lacks | Risk |
| --- | --- | --- | --- |
| #352 | `fix/mobile-search-no-pin-loop-20261126` | Provider-level guard in `SearchContext.tsx`: skip `setDeliveryByKey` when no-pin outlet statuses are already `unknown` | Low; 12 lines; complements the merged test-mock fix. Retargeted to master during follow-up; merge conflict remains; preserve the stable API mock and add a bounded unstable-reference regression |
| #351 | `fix/ci-evidence-metadata-20261125` | `steps.length === 0 && runner_id in (0, null) && runner_name in ('', null)` classification in `diagnose-actions-run.mjs` + regression test | Low; CI diagnostics only |
| #338 | `fix/p1-buyer-mobile-city-fee-unknown-20261123` | `CitySnapshot` scoping in `useCityDelivery.ts`, unknown-not-Gurgaon fee behavior, CartScreen and tests | High user impact: buyer-visible delivery fee. Needs mobile TSX + manual screen check |
| #337 | `audit/architecture-agent-20261123` | Agent profile line + `docs/audit/architecture-audit-2026-11-23-agent.md` | Docs only |
| #339 | `chore/engineering-agent-skills-20261123` | 25 files: `.opencode/skills/*` and agent-directory/AGENTS links | Docs/agent policy; run `check:agents` and `check:agent-instructions` |
| #340 | `docs/focused-audit-cleanup-20261123` | 14 docs: payment architecture, release process, security, webhooks, API matrix reconciliation | Docs only; some deletions are large, needs content review |

## Recommendation, in order

1. **Merge #352 first.** It closes the provider half of the render-loop defect whose test half was
   fixed in #353. Retarget to `master`, confirm the merged test fix still passes, run the TSX gate.
2. **Reconcile #348, do not merge wholesale.** The database guard and tests are already on master.
   Review all eight paths, retaining newer Redis isolation and catalog/documentation changes. Close only after every unique change is accounted for.
3. **Reconcile #351 next.** It is stacked on the older integration branch, not master. Retarget, preserve the current lessons ledger, and run the diagnostic test.
4. **Review #338 before any release.** It changes a buyer-visible fee from a stale/demo value to
   `UNKNOWN`; verify the checkout quote remains the only payable authority and run the mobile TSX gate.
5. **Reconcile #337 + #339 + #340 as one docs/agent PR.** #339 also changes executable policy checks and package scripts; review permissions, current payment and API contracts, and run `check:docs`, `check:agents`, `check:agent-instructions` and relevant checker tests.
6. **Close #342–#346 and #349** after one final per-file diff against master.

Do not merge more than one of these per verified head, and do not treat a zero-step Actions run as a
verdict.

## Not verified

- No emulator, physical-device or browser journey was executed for this merge.
- No deployment, migration or production configuration change was made.
- GitHub Actions produced no steps or logs (issue #54); the root cause of runner allocation remains
  outside this repository.
- #342–#346/#349 equivalence is a symbol-level spot check, not a line-by-line proof.
- #352, #348, #351, #338, #337, #339 and #340 were not built or tested in this session.

## Follow-up source audit — 2026-11-26

Pinned master `9f8be765c08ef9e860189560902a1f6e431c3e21`; PR #348 head `3a0ec5fd8a97dd89c5709ba71db4b54d57f1388a`.

- Exact matching GitHub blob SHAs on both heads: `scripts/test-db-guard.ts` (`733bf11984ad5abea15d858e69e1ac0660e85485`), `scripts/test-db-guard.test.ts` (`9d419bb5db8abf9843cf0b75b9fcbfbfe49ff9b6`), and `scripts/setup-integration.test.ts` (`816397b9933104266b06f78e1ceedf821f55d238`).
- `scripts/setup-integration.ts` differs, but the `ensureTestDatabase` implementation and `ownedTestDb = ensureTestDatabase(testDb)` call are present on master. Master also imports the Redis isolation guard. Do not overwrite it with the older PR file. The four remaining documentation/config paths and other setup differences still need reconciliation.
- #352 is retargeted to master, remains draft and GitHub reports it is not mergeable. Its old head was 15 commits behind master. A passing assertion with the stable API mock is insufficient to exercise the unstable-reference loop; add a bounded regression.
- #351 is also 15 commits behind master, with three changed paths including the shared lessons ledger. Do not replace the newer ledger.
- The connector exposes commit messages and file patches but not tree/parent metadata; the historical tree equality is reported evidence, not independently reconfirmed by this audit. CI and runtime gates were not executed here. No merge or closure.
