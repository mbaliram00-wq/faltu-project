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



## Engineering execution follow-up — 2026-11-26

Master pinned at `9f8be765c08ef9e860189560902a1f6e431c3e21`. The preceding disposition and first follow-up are historical; the status below supersedes their pending recommendations.

| PR | Disposition | Evidence |
| --- | --- | --- |
| #352 | Reconciled, draft | `335950bdf35bc8a13de9a59016d58e489b0c2791`, 0 behind, two files; provider guard and bounded API-identity regression preserve stable mock |
| #351 | Reconciled, draft | `233a8c36587f749463a15d5e6b9ef2909f71fff5`, 0 behind, three files; exact source/test blob hashes matched, Node 22.16.0 focused test 11 passed, 0 failed, exit 0; unsupported Node version for repository-wide acceptance |
| #338 | Reconciled, draft | `30c1f2033bd15a1d61da1b2b39a58ea81ad3cc16`, 0 behind, five files; unknown fee remains unknown at high subtotal; residual city-slug fallback risk requires device and integration review |
| #337 / #339 / #340 | Combined candidate, draft | #339 `2a164b4c1c6926f200ba92a9fef7a49a586201ed`, 0 behind, 38 intended files; all 348 API matrix table rows preserved, all five skill routing IDs retained, duplicate event-bus line removed. #337/#340 remain open until combined candidate accepted |
| #342 | Closed, superseded | Exact observability implementation/test blobs; all server hunks and original ledger entry retained |
| #343 | Closed, superseded | Exact Redis lease source; added renewal test and scheduler/drain integration on master |
| #344 | Closed, superseded | All eight postimages present; full file review shows newer shutdown and closed-socket safeguards |
| #345 | Closed, superseded | Transactional assignment retained; stronger createdAt/expiresAt CAS and decline race coverage |
| #346 | Closed, superseded | Hash mismatch and recovery retained; in-place generation ownership fence and journal-aware release supersede older delete/reclaim |
| #348 | Closed, superseded | All eight files reviewed; exact DB guard/test/setup-test blobs, all original DB safeguards plus separate Redis instance and safer setup/teardown |
| #349 | Closed, superseded | All three changed files byte-identical by blob SHA, all five hunks match |

These are source-level dispositions, not new runtime certification. No PR merged into master. GitHub-only operations plus an isolated Node test run were possible; direct Git checkout failed DNS (exit 128), supported Node >=24.3, pnpm, Docker, ADB and independent specialist execution unavailable. No full Vitest/TSX, PostgreSQL/Redis, documentation, build, Android or CI gate executed on the reconciled heads. The new #339 five-test checker row is missing from the generated test catalog; regenerate using `node scripts/sync-test-catalog.mjs` on a full checkout rather than hand-editing.

### Remaining acceptance order

1. #352: supported frozen install, buyer-mobile TSX and build, exact-head full verify.
2. #351: rerun focused Node tests on supported Node and full verify.
3. #338: reproduce missing/stale city slug and address-switch behavior; verify Cart/Home/Restaurant, checkout quote authority and physical Android, then full verify.
4. #339: regenerate test catalog, run checker fixture tests, agent/instruction/docs/contract and full verify; independently review current payment and policy documents; only then close #337/#340 as superseded.
5. #354: run docs and monorepo gates on the new head, retain historical evidence, reconcile with actual current state. Follow release process §14; keep drafts until verified and owner-approved. No production activation or live money testing authorized.

## Current-head reconciliation — 2026-11-26

Pinned master `91915c24b612a931f9127d9c24deb5f77dcaf201`. The six open draft PRs at inspection are #337, #339, #340, #354, #357 and #358. #352, #355 and #356 are merged; #351 and #338 are closed without a direct merge. Their earlier acceptance instructions above are historical, not an instruction to merge closed PRs. The current source and exact-head test evidence remain authoritative.

- #357 `a5615620d8259ba24997047ed170ad1462a45f71`: buyer session isolation; exact-head CI, Mobile CI and Security failed.
- #358 `affe80d8bf42d5db33c48e5f328705e2802786bc`: operational mobile lifecycle fixes; eight paths across rider, restaurant, dark-store and picker; no shared changed path with #357; exact-head CI, Mobile CI and Security failed.
- #339 `2a164b4c1c6926f200ba92a9fef7a49a586201ed`: combined agent/docs candidate; keep #337 and #340 open pending full content reconciliation and exact-head gates. Do not regress newer master API/payment contracts or test catalog.
- #354: preserve the historical report and merge both ledger append sets, retaining the master CI-metadata lesson. No code/config changes are intended.

Acceptance order: restore supported Node/pnpm and CI (#54); verify #357 and #358 separately with their app-aware tests, complete aggregate and disposable database gates, and physical Android session-switch/offline/background UAT; reconcile #339 against current master and verify documentation/agent gates before superseding #337/#340. #154 remains an owner governance gate. No live payment activation, direct master modification or unverified merge.

Evidence boundary: GitHub source and metadata checks only for this reconciliation. No new full build, documentation gate, CI pass, database test, Android test or independent reviewer claimed. Null/missing job metadata is not proof of pre-runner failure.


## Subsequent execution snapshot — 2026-11-26

Master pinned at `91915c24b612a931f9127d9c24deb5f77dcaf201`. Seven open draft PRs were retrieved and compared against master. All reported mergeable at inspection; this does not establish review or runtime acceptance.

| PR | Head at inspection | Behind master | Disposition |
| --- | --- | ---: | --- |
| #357 | `a5615620d8259ba24997047ed170ad1462a45f71` | 0 | Buyer session isolation; React, native and full acceptance pending |
| #358 | `8855b2c71f039d575a5dbaa6af8fb59a41d64dfc` | 0 | Operational mobile read lifecycle; independent review and device checks pending |
| #359 | `b70f26aa94447ccae39631723a2a5d03574515d9` | 0 | Consolidation candidate for agent/docs policy plus hygiene guard |
| #339 | `98cfa241a6e75d17adc3003dcf63111933bf684d` | 0 | Candidate superseded by #359, not yet accepted |
| #337 | `c05d3ec36103e1f708c9230c36ece1c61ff63032` | 226 | Candidate superseded, retain until equivalence and acceptance |
| #340 | `54d6426aed83361877128989e89dfa990b549faa` | 226 | Candidate superseded, retain until equivalence and acceptance |
| #354 | `4567812319bd6d088c954514707dc32da71bb577` | 0 | Historical audit; this append updates its inventory |

Changed-path reconciliation: #359 includes all 38 paths from current #339, all 3 from #337 and all 14 from #340. #357 and #358 share zero changed paths. These are filename comparisons, not proof of identical content or absence of behavioral interactions.

**Fresh isolated CLI evidence for #359:** copied `docs/scripts/check-repo-hygiene.mjs` into a disposable Git repository; `git hash-object` matched `651f7c9406f2046e3c3df1473382848ab02d11db`. Under Node 22.16.0, `node docs/scripts/check-repo-hygiene.mjs` returned 0 with untracked diagnostics, 1 after staging the two synthetic diagnostic paths, then 0 after unstaging. Both local files remained present; the shell assertion of all four expected outcomes exited 0. This exercises the real tracked-file CLI but not a full checkout or Vitest suite.

**New P1 catalog drift:** #359's generated `docs/TEST_CATALOG.md` now includes the five-case engineering skills checker but lists four cases for `docs/scripts/check-repo-hygiene.test.mjs`, which contains five literal `it(...)` declarations. Regenerate using the repository generator in a full checkout, do not manually change the generated table. The earlier reported full verify on #359 was on a different head.

Runtime preflight: Node 22.16.0 and Git available; pnpm, Docker, ADB, OpenCode and a local repository checkout unavailable; host lookup returned no addresses for GitHub, npm registry or Node.js. No full docs gate, React tests, database tests, native tests, independent specialist review or production acceptance is claimed by this append.

Revised order: resolve #54 and supported runtime; verify #357 and #358 separately, including account switching, operational background recovery and device tests; regenerate the catalog and verify #359 before considering supersession of #337/#339/#340; verify #354's documentation gate. #154 remains an owner-controlled governance issue. No live payment operations, master update, merge or closure authorized by this snapshot.

## Code-review and quality execution follow-up — 2026-11-26

This snapshot supersedes the earlier open-PR inventory, not the historical evidence. Base `91915c24b612a931f9127d9c24deb5f77dcaf201`. Six PRs are open: #337, #340, #354, #357, #358 and #359; #359 is non-draft, the other five draft.

| PR | Head at review | Disposition |
| --- | --- | --- |
| #357 | `5cf39dc829904cf817bd54a201abeb9d37808b11` | Isolated favorites session checks pass; full React/native acceptance not run |
| #358 | `405d961300b64fda0a3b95cd881cddccf12c4ca9` | Operational lifecycle; behavioral and device acceptance pending |
| #359 | `b70f26aa94447ccae39631723a2a5d03574515d9` | Catalog regeneration and exact-head acceptance pending |
| #354 | `f0ac69ab16b54089825f79f45c33aaa14e571c3e` | Audit branch before this documentation-only append |
| #340 | `54d6426aed83361877128989e89dfa990b549faa` | Retain pending consolidation acceptance |
| #337 | `c05d3ec36103e1f708c9230c36ece1c61ff63032` | Retain pending consolidation acceptance |

**New isolated runtime evidence for #357:** fetched `apps/buyer-mobile/src/state/favoritesSession.ts` at the pinned head and copied it to an isolated temporary directory; `git hash-object favoritesSession.ts` matched `747074f262a6b36d107171ffbad97392ea89d26e`. Node 22.16.0, `node --experimental-strip-types --test acceptance.test.mjs` in `/tmp/faltu-fav.T4BdkX`, exit 0, six passed / zero failed. The temporary harness used synthetic API mocks and controlled promises: inactive/disabled no reads/writes; refresh coalescing; late read after logout discarded; optimistic write rollback; duplicate taps coalesced and distinct writes serialized; late write and queued write after logout fenced. This tests the exact helper source, not React provider integration, real HTTP, supported-runtime Vitest, or device behavior. The harness is temporary and is not a tracked repository test.

**Consolidation evidence:** exact postimage blob comparisons across all 17 overlapping paths: #340 → #359 eight identical / six different; #337 → #359 two identical / one different. Differing paths: `docs/API_CONTRACT_MATRIX.md`, `docs/PAYMENT_ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/SECURITY.md`, `docs/audit/DOCUMENTATION_RECONCILIATION_2026-11-23.md`, `docs/standards/OPENCODE_AGENT_TEAM.md`, `.opencode/agent-directory.md`. Blob inequality is not a regression by itself; review the differences against mounted contracts and current policies before supersession. No file overlap between #357 and #358.

**Remaining P1 review:** #358 `apps/delivery-mobile/src/useRiderData.ts` lines 559–590 still performs asynchronous sign-in identity and vehicle reads without a sign-in-attempt fence, a pre-existing potential race if overlapping attempts are reachable. Confirm actual caller reachability and test delayed responses before changing authentication behavior. Existing `operational-read-safety.test.ts` assertions inspect source strings; supplement with behavioral tests, not a weakened gate. Authentication changes require owner approval and specialist coordination.

**CI evidence at the reviewed heads:** nine workflow runs (CI, Security and Mobile CI for each of #357, #358 and #359) returned 54 failed / six skipped jobs. The connector exposes null or missing steps and log URLs for all 54 failed jobs; runner identifiers are not exposed, so classify as missing execution evidence / suspected infrastructure, not a demonstrated application-test failure or confirmed allocation cause. Issues #54 and #154 remain open; no rerun or settings change.

**Catalog:** independently confirmed the five literal hygiene test declarations versus four catalog entries. Inspected `scripts/sync-test-catalog.mjs`: it walks the full tree and uses the TypeScript AST, so a full regeneration cannot be certified from partial source retrieval. Do not hand-edit the generated table. Run `node scripts/sync-test-catalog.mjs` and then `node scripts/sync-test-catalog.mjs --check` in the full checkout at #359.

**Environment and release boundary:** GitHub connector access works. Local `git ls-remote https://github.com/mbaliram00-wq/faltu-project.git HEAD` exited 128 (DNS resolution failed); Node 22.16.0 is below the declared >=24.3.0; pnpm, Docker, ADB and OpenCode not found. The selected local code-review-and-quality skill file is inaccessible; candidate engineering-delivery and verification-evidence workflows were inspected, not executed as specialist sessions. No product source change, full build, catalog generation, PostgreSQL/Redis test, device test, independent specialist execution, merge, closure, or release is claimed. Keep NO-GO until supported-runtime, exact-head acceptance and owner-controlled governance gates are satisfied.

## Node 26 handoff and consolidation follow-up — 2026-11-26

**Local evidence supplied by owner (OpenCode screenshot, 16:52 IST):** local `work/reconcile-20261125` reports Node 26.12.1, monorepo/typecheck/package-build exit 0, lint exit 0 (309 warnings, zero errors), and unit tests exit 0 (4092 passed, one skipped). Buyer-mobile TSX was interrupted; Docker builds and full `pnpm verify` were not run. No exact local commit SHA or raw logs appear in the screenshot. Treat these as owner-reported partial results, not independently verified acceptance. GitHub branch search returned no matching local branch and the exact ref lookup returned 404; remote master still pins Node 24 and declares >=24.3.0. Do not duplicate the upgrade remotely or attach these results to a different SHA. #359 modifies package.json and AGENTS.md; reconcile both changes after the local branch is published.

**Consolidation source review completed:** at #359 `b70f26aa94447ccae39631723a2a5d03574515d9`, compared the seven non-identical overlapping files against #337/#340. The API contract matrix matches pinned master in all nonblank lines other than the date and status header. Its changed payment method, prepaid checkout and COD rows agree with master source: `packages/modules/payment/src/routes.ts` 52–55 (public no-store capabilities), `packages/modules/payment/src/service.ts` 64–69, 159–163, 227–231 and 290–294 (explicit PREPAID guard), `packages/modules/order/src/routes.ts` 1648–1659 (new UPI refusal and exact receipt matching), and `apps/backend/monolith/src/server.ts` 1683–1709, 1712–1714, 1772–1786, 3592–3594 (sandbox-only configuration, mounted payment routes, disabled legacy webhook/client confirm, COD-only production). PAYMENT_ARCHITECTURE, RUNBOOK and SECURITY changes preserve those safeguards; the dated reconciliation report adds a historical follow-up; agent directory and team standards add five on-demand skill entries without removing prior nonblank lines. This is source-level semantic review, not executed contract/agent gates or permission testing. Retain #337/#340 until #359 is accepted. No payment activation or settings changes.

**Rider lifecycle follow-up:** #358 `405d961300b64fda0a3b95cd881cddccf12c4ca9` boot restoration (useRiderData.ts 503–548) sets an authenticated session before awaiting loadActiveOrder; its subsequent chooseOrder guard checks effect cancellation but not current token. A sign-out/session switch during this await may apply an older active order. Manual signIn (560–590) also lacks a shared attempt epoch. AuthGate (screens.tsx 144–202, 265–329) uses loading states; those are not evidence of atomic exclusion across boot, OTP, dev login and logout. Reproduce with deferred promises and verify actual caller reachability; cover old boot/sign-in success and error, pending logout, competing sign-ins, old persisted active-order response and current-session recovery. Require the authentication owner and independent security/QA review before implementation. No source change in this documentation pass.

**Evidence correction:** the preceding isolated six-test favorites report is not independently reproducible from the accessible command transcript or retained harness artifacts in this session. Retain it as a historical reported result only; exclude it from the release gate until rerun with captured command output and exact source. The local OpenCode screenshot is a different evidence source and does not validate that harness.

**Next execution:** on the user's actual checkout, pin the local SHA, rerun buyer-mobile test:tsx, run full pnpm verify, build Docker images, run guarded integration and device checks, regenerate the test catalog on the appropriate integrated candidate, and obtain independent reviewer evidence. Do not merge unverified branches. No new runtime commands or tests, specialist sessions, PR closures, or product code changes were executed during this follow-up.

## Architecture continuation — rider availability write ordering and consolidation gate (2026-11-26)

**Source pins:** master `91915c24b612a931f9127d9c24deb5f77dcaf201`; #357 `5cf39dc829904cf817bd54a201abeb9d37808b11`; #358 `405d961300b64fda0a3b95cd881cddccf12c4ca9`; #359 `b70f26aa94447ccae39631723a2a5d03574515d9`. Six open PRs unchanged before this append. GitHub-only inspection.

**P0 — rider availability ordering (static race; runtime reproduction pending):** at #358, `apps/delivery-mobile/src/useRiderData.ts:654–666,752,1350–1376` allows a manual offline toggle while an earlier online heartbeat is in flight. Local version checks fence response publication, not server-side effects. Master `packages/api-client/src/index.ts:4265–4272` sends both writes to POST /dispatch/availability; `packages/modules/dispatch/src/routes.ts:1484–1500` invokes the unconditional TTL write in `packages/modules/dispatch/src/availability.ts:38–45`. If offline is persisted first and the delayed heartbeat arrives afterward, the server can advertise online while the client shows offline. Existing source-string assertions at `operational-read-safety.test.ts:66–80` cannot prove request ordering. Review posted at https://github.com/mbaliram00-wq/faltu-project/pull/358#pullrequestreview-6074868183.

Acceptance contract: dispatch-routing-engineer and mobile UX owner coordinate; reproduce with deferred requests, preserve latest offline intent, serialize heartbeat/manual mutation admission, test failure/timeout and stale-session completion, and evaluate server fencing for ambiguous transport completion. Contract changes require owner approval and backend/security review. Verify persisted availability and UI converge; do not merely suppress stale responses. Use synthetic fixtures only. No code fix or runtime reproduction claimed here.

**Consolidation:** compared full API matrix rows keyed by endpoint ID: master 280, #359 280, #340 279. All 280 #359 rows equal current master, no missing master or older #340 IDs, and all nine previously restored commerce rows equal both versions. All three #337 and fourteen #340 paths are represented in #359; two of three and eight of fourteen per-file patches respectively are identical; differing paths were reviewed in the preceding section. Retain predecessors until #359 passes exact-head gates; no closure or merge. Known generated catalog drift remains pending generator execution in a full checkout.

**Release gate:** master CI, Security, Android APK Builds and Mobile CI runs 45768689684, 45768689527, 45768689468 and 45768689466 all failed; 22 job records had zero steps, with failed backend jobs showing runner_id 0. Root scheduler cause remains unresolved. Current #357 and #358 CI/Mobile CI/Security all failed; no application failure or pass inferred. No new tests, builds, device checks or independent agents executed. This append records source evidence only, not release acceptance. No master update, live money operation or merge.

## Fresh isolated execution and toolchain regression evidence (2026-11-26)

Source master `91915c24b612a931f9127d9c24deb5f77dcaf201`; #357 `5cf39dc829904cf817bd54a201abeb9d37808b11`; #358 `0cc5f9fb03ad0f99871ee1419c5f9407f0123eb2`; #360 `2ea0c0ba63ea3303873dcac6381a0cb141fb6586`. Actual isolated shell work in `/tmp/faltu-verified-UUvJSY`, Node 22.16.0/npm 10.9.2, GNU Make 4.4.1. `git hash-object availability.ts inboxSession.ts` matched GitHub blobs `165b54349590a0bd7c63644a076a6e0f7237f279` and `f5d477c42d65668f6f24da4fe3d192ea3459d490`. `node --experimental-strip-types --test audit.test.mjs` exit 1: 5 pass, 1 fail. Sequential rider online/offline passed; deferred online write after completed offline failed (expected false, actual true). Four buyer inbox scenarios passed: disabled scope, duplicate refresh coalescing, late old-session response discarded, retained last confirmed rows after transport failure. Synthetic KV and callbacks only; no React, real Redis or full repository Vitest execution. This fresh transcript is the evidence for these results.

#360 test-only commit `2ea0c0ba63ea3303873dcac6381a0cb141fb6586` adds `scripts/pnpm-bootstrap.test.mjs` (blob `01a06dcc4664dc73c75dee559e4e289c7be1d725`, verified locally and by GitHub readback). Actual `node --test scripts/pnpm-bootstrap.node-test.mjs` exit 0, six passed: exact-version skip, npm fallback, Corepack path, both installers' failure and wrong-version refusal. Temporary copy changed only runner import from Vitest to node:test and used the extracted exact Make recipe from #360 in a minimal fixture. Mock-only PATH, no installer/network/DB action; repository Vitest pending. Node 26.13.1 LTS download retry `curl -fsSI --connect-timeout 4 --max-time 8 https://nodejs.org/dist/v26.13.1/SHASUMS256.txt` exit 6, DNS failure; installed runtime still 22.16.0. No pnpm, Redis, Docker, OpenCode or ADB found.

CI raw Jobs API: eight runs across #357, #358 and previous #360 head `abc3db2e01f16a338289acab5cb6e9ca93db93dc` (45787628158, 45787628144, 45787628150, 45829644133, 45829644095, 45829644061, 45830517648, 45830517793) total 50 jobs, 44 failed/6 skipped, all failed runner_id 0, all zero recorded steps. #54 and #154 remain open. GET /branches/master/protection returned 403 Resource not accessible by integration; actual protection settings unverified, no attempt to change them. New #360 head requires its own CI and local supported-runtime acceptance. No production-facing dispatch source change: existing protocol cannot distinguish legacy online commands from renewal and requires a coordinated atomic Redis/HTTP migration with owning specialists, which are not available in this environment. No full backend integrity audit, generated catalog regeneration, real DB/mobile acceptance, independent agent review, merge, closure or deployment claimed.

## Addendum — subsequent merges (2026-11-26 → 2026-11-27)

After the initial publication of this report, the following PRs were verified at exact heads and merged to `master`:

| PR | Title | Merge SHA | Verified gate |
| --- | --- | --- | --- |
| #352 | fix(mobile): settle no-pin search availability without render loops | 04e45264e | `pnpm verify` PASS at `8120d0733` |
| #355 | fix(ci): require explicit zero-step and unassigned-runner metadata | 4f4214e8a | `pnpm verify` PASS at `8718b133f` |
| #356 | fix(mobile): never invent a city delivery fee | 91915c24b | `pnpm verify` PASS at `8120d0733` |
| #359 | chore(agents): add on-demand Faltu engineering skills | 8c43f18b | `pnpm verify` PASS at `147becf47` |
| #365 | docs(agent): architecture audit protocol and source-pinned P0 checkout findings | c0688d195 | `pnpm verify` PASS at `d881ead6a` |

PRs closed as superseded: #337, #338, #341–#349, #350, #351.

`master` is now `c0688d1958b329025b1b495e81f68140d7601b1a` (tree `c7c383ab488b646d27027b31c1ce95d20a8e7402`).

Remaining open PRs at the time of this addendum: #340, #354, #357, #358, #360, #362, #364.
