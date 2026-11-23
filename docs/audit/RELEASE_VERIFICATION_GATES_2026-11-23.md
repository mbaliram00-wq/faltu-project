# Faltu — Release verification and checkout integration gates

**Status:** Partial — GitHub source/CI readback; not a passing execution report.
**Evidence date:** 2026-11-23 (UTC).
**Scope:** Grocery/quick commerce and restaurant delivery only. No live-payment changes or app rollout.

## 1. Exact revisions inspected

| Item | Revision | Disposition |
| --- | --- | --- |
| Base `master` | `196661a3d361af8202dbc3f424e7d0b3ba93ff65` | Source baseline, not a live release |
| [#304](https://github.com/mbaliram00-wq/faltu-project/pull/304) | `7dd36da8373e9f89100af77d2f2ee27db3f2aa66` | Draft; city fees, pins, add-ons, buyer retry |
| [#319](https://github.com/mbaliram00-wq/faltu-project/pull/319) | `cf66f0f91e302ed1b9ec449c39e51a9c32dd0544` | Draft; atomic order/checkout idempotency |
| [#307](https://github.com/mbaliram00-wq/faltu-project/pull/307) | `dd12a1196754e640872867ac6ec08bd70590ac97` | Draft; COD-only production, YouPI sandbox |
| [#320](https://github.com/mbaliram00-wq/faltu-project/pull/320) | `fd1864b1b29bd0fcffe8d620fa368c6b321283a1` | Draft; ESLint worktree isolation and no-step Actions guard |

An earlier local YouPI verification report contains some executed tests but covers older worktree revisions. Its results are not evidence that `dd12a119` passes. The historic 2026-11-21 monorepo assessment likewise refers to a different revision and earlier app inventory.

## 2. Verification status and runner root-cause boundary

- PR #319 retry of [CI 45121908893](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45121908893) was accepted. Retried gate job `137521118458` failed with no steps. Log request returned `BlobNotFound`.
- New PR #320 triggered [CI 45123300179](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45123300179) and [Security 45123300326](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45123300326); gate `137521812287` and security audit `137521812657` both yielded `steps: []`. This reproduces the issue across unrelated changed files.
- PR #320 follow-up also wires the existing read-only Actions diagnostic Node:test suite into root `pnpm verify`, and changes its classifier to reject all-skipped / successful-looking zero-step jobs. Latest head `fd1864b1` [CI 45124711497](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45124711497), [Mobile 45124711509](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45124711509) and [Security 45124711517](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45124711517) are failed; sampled gate/mobile/security job step queries return `[]`. New source fix and tests are **not executed** in a supported toolchain.
- [Runner issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open. The job metadata supports a **pre-execution / runner or Actions-policy failure symptom** only, not an identified billing/permissions cause and not any result for TypeScript, lint, Vitest, Docker or security scanning.
- `master` protection is tracked by [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154). Never infer enforceability from an open issue or disable required checks to merge.

## 3. Actual checkout source overlap

The changed-file inventories of #304, #307 and #319 have **18 paths changed by at least two PRs**, including:
- All three: `apps/backend/monolith/src/server.ts`, `packages/modules/order/src/{repository,routes}.ts`, `packages/modules/order/src/order.test.ts`, `docs/{API.md,API_CONTRACT_MATRIX.md,openapi.yml,openapi.json}`.
- #304 + #307: `apps/buyer-mobile/src/{domain/checkout.ts,screens/CheckoutScreen.tsx}`, `apps/buyer-web/src/main.ts` and checkout tests.
- #304 + #319: `packages/modules/cart/src/service.ts`, `packages/modules/order/src/service.ts`, `packages/modules/cart/src/cart.test.ts`.
- #307 + #319: `packages/modules/cart/src/{routes.ts,routes-checkout-replay.test.ts}`, `docs/TEST_CATALOG.md`.

These are changed-file overlaps, **not** a claim that every path has an unresolved Git merge conflict. Do not approve independent merges. The integration candidate must preserve all three feature contracts and review the combined diff as a new revision.

**Observed policy collision requiring a deliberate decision:** #304's draft and tests still reference initiating Razorpay for new quick-buy payments, while #307 retires Razorpay **new checkout** and explicitly disables production prepaid. In the integrated candidate, preserve #304's per-intent key, server-priced fees, pin and safe retry behavior, but do **not** revive the Razorpay new-checkout/native path. Update tests to assert production COD-only and sandbox YouPI-only new prepaid checkout. Historic Razorpay charge/refund reconciliation remains a separate liability and must not be erased or silently marked paid.

**Integration dependency ordering (planning only):** establish #304 serviceability/pricing and #319 atomic idempotency as the order-side baseline, then reconcile #307 payment-tender and webhook semantics in a single isolated integration branch. Resolve individual hunks against domain ownership, not by taking an entire file from the newest branch. Do not write a merge commit before exact-head build/integration capability and independent review are available.

## 4. Reconciliation protocol — one writer, multiple independent reviewers

**Owner:** `faltu-lead` integrates only after domain-owner approval; available repository agent profiles are delegation contracts, **not processes executed** in this audit.

1. **Order + Backend & Data:** reconcile `createOrder` and `OrderCreationIdempotency` so order insertion and claim linkage commit in one PostgreSQL transaction. Same-key/same-payload replay returns the same order; changed intent fails closed. Never use Redis as durable authority.
2. **Serviceability + Backend & Data:** retain server-owned city fees/surge, store-city match, real open/radius/pin rules, and explicit missing city-price denial for both direct and quoted checkout. No buyer-supplied total may be authoritative.
3. **Inventory/Fulfilment + QA:** verify a single reserved/consumed/released stock effect per order under concurrent requests, timeout after commit, orphan holds, and process-death retry. Separate restaurant menu availability from grocery stock.
4. **Payments/Ledger + Security:** production remains COD-only; experimental YouPI may run only against approved isolated sandbox. Do not use observer webhook, signed payload, claimed UTR or browser success to mark bank settlement or confirm/advance orders. Preserve historical Razorpay rows/refund liabilities.
5. **Mobile/Web + QA:** retain original buyer-scoped idempotency keys across offline/timeout/restart and prevent second-intent replay. Distinguish COD, pending prepaid, canceled payment and unresolved gateway status; test confirmed retry, serviceability rejection and low-end Android accessibility.
6. **Independent reviewer:** reconcile HTTP/OpenAPI/contract matrix, migration chain and all changed test assertions. Do not change a test merely to hide a genuine money/stock failure.

## 5. Mandatory exact-integration-head verification

Start with readback of `git rev-parse HEAD`, `git status --short`, Node/pnpm versions, applicable nested `AGENTS.md`, Prisma schema/migrations and changed files. Require a clean isolated checkout; all results must record **commit SHA, command, working directory, exit code and sanitized log/artifact**.

```bash
pnpm install --frozen-lockfile
pnpm build:packages
pnpm typecheck
pnpm --filter @faltu/modules/order test
pnpm --filter @faltu/modules/payment test
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-web build
pnpm check:migration-chains
pnpm check:api-contract
pnpm check:monorepo
pnpm verify
```

Then, and **only after** satisfying `scripts/test-db-guard.ts` against an owner-approved dedicated disposable PostgreSQL test database distinct from `DATABASE_URL` and disposable Redis, run `pnpm test:integration`. Run separate browser critical journeys and unlocked physical low-end Android/Maestro tests. No live payments, demo seed on working DB, production changes or fake payout proofs.

**Required negative-case acceptance:** same key with same/different payload; two intentional same-SKU purchases; simultaneous checkout on different replicas; crash after database commit but before HTTP response; Redis loss; price change, bad/absent PIN, wrong store-city and closed outlet; out-of-stock/orphan reservation; cancellation/refund race; signed forged/replayed YouPI callbacks; historic Razorpay refund reconciliation; buyer/account/store isolation. Every scenario needs executed evidence.

## 6. Owners and immutable stop conditions

| Gate | Owner | Done when |
| --- | --- | --- |
| Runner recovery | GitHub owner + DevOps | Exact-head jobs actually run with nonempty steps/logs and green independent CI/Security/Mobile results |
| Financial controls | Payments/Ledger + Finance/Legal | Gateway licensing/bank model approved; real refund and bank-verified settlement process demonstrated before enabling any prepaid production flow |
| Checkout correctness | Backend/Order + Inventory + QA | Exact integrated-commit money, idempotency, stock, tenant and serviceability suites pass |
| Branch governance | Repository owner + Security | Active protection and review checks verified against `master`; issue #154 resolved by evidence |
| Product acceptance | Buyer Web/Mobile + QA | COD and sandbox-only browser/Android retries, error/offline, accessibility and process death pass |
| App portfolio | Product Architect + role owners | Retained seven web/five mobile clients have critical workflow/role-parity acceptance; supplier receipts and rider/picker flows not lost |
| Operations | DevOps + Operations | Staging deployment, rollback, encrypted backup/restore, current approved Bihar serviceability and observed SLA recorded |

**Decision:** BLOCKED for merge or production deployment. Documented source changes, authored tests, prior worktree runs and zero-step workflow failures cannot be called exact-head executable passes.

## 7. Verification-tooling follow-up — same audit date

- [Draft PR #320](https://github.com/mbaliram00-wq/faltu-project/pull/320) at `fd1864b1b29bd0fcffe8d620fa368c6b321283a1`: isolates local lint worktrees, adds a worktree regression test, and makes the read-only Actions classifier return `NO_EXECUTED_STEPS` instead of a clean verdict for all-skipped or successful-looking zero-step jobs. Its built-in Node tests are included in root `pnpm verify`. Authored **only**, not passed.
- [Draft PR #322](https://github.com/mbaliram00-wq/faltu-project/pull/322) at `49110256031a94d9784d0793762d822d9ecbceab`: limits happy-dom buyer TSX workers to two and inlines AsyncStorage's ESM package in Vitest. This is test-configuration-only, intended to address earlier extensionless ESM/worker OOM failure evidence; it **must be reproduced and retested** on Node 24 before being called fixed.
- [Security issue #321](https://github.com/mbaliram00-wq/faltu-project/issues/321): tracks refreshing the historical dependency advisory count on the **current** lockfile; do not claim 2026-11-21's 74 advisories persist unchanged.
- PR #322 [CI 45125080948](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45125080948), [Mobile CI 45125081017](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45125081017) and [Security 45125080822](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45125080822) failed. Explicit step queries for buyer-mobile `137527459282`, gate `137527458731` and dependency audit `137527458319` all returned `[]`; no executable acceptance is evidenced.

No feature branches were merged and no production payment or GitHub repository governance settings were changed.

## 8. Open PR refinement register — 2026-11-23

**Snapshot:** 20 open PRs in `mbaliram00-wq/faltu-project` on 2026-11-23. Ten are draft feature/verification/documentation PRs, ten are Dependabot dependency PRs. This register is a **review and integration plan, not proof of code correctness or a merge authorization**. Source: GitHub PR metadata and changed-file inventories. Current branch heads below were read before this report update.

### A. Feature, correctness and verification PRs

| PR | Exact inspected head | Owner / refinement decision | Minimum acceptance before ready |
| --- | --- | --- | --- |
| [#325](https://github.com/mbaliram00-wq/faltu-project/pull/325) | `432ebfb3` | DevOps + QA; retain explicit pnpm pin, independently reproduce reported 80 failing local tests; reconcile shared ESLint change with #320 rather than overwriting one | Captured Node 24/pnpm 10.33 clean install, failure list/baseline comparison, `pnpm verify`, at least one runner-backed job |
| [#320](https://github.com/mbaliram00-wq/faltu-project/pull/320) | `fd1864b1` | DevOps + QA; keep no-executed-step classifier and regression tests; deduplicate `eslint.config.js` hunks with #325 | Run Node test `node --test scripts/diagnose-actions-run.test.mjs`, lint, `pnpm verify`; zero-step run must not return pass |
| [#322](https://github.com/mbaliram00-wq/faltu-project/pull/322) | `49110256` | Mobile platform + Test Automation; verify AsyncStorage 3.1.1 ESM and two-worker mitigation against reproducible TSX failure | `pnpm --filter @faltu/buyer-mobile test:tsx` and `build` on Node 24 and low-memory host, with no skipped cases |
| [#304](https://github.com/mbaliram00-wq/faltu-project/pull/304) | `7dd36da8` | Serviceability + Order + Backend; server-owned city fees, store-city/PIN validation and retry contract are required. Replace any new Razorpay-specific quick-buy assumption when integrated with #307 | Same price and payable total across quote/direct order; wrong city, unset price, invalid PIN, stale price, add-ons and deliberate retry tests |
| [#319](https://github.com/mbaliram00-wq/faltu-project/pull/319) | `cf66f0f9` | Order + Inventory + Backend; atomic order/idempotency claim and stock operation keys; integrate **with** #304, not independently approved on changed-file count | Real guarded PostgreSQL concurrency, same/different key/payload, commit-then-response-loss and stock single-effect cases |
| [#323](https://github.com/mbaliram00-wq/faltu-project/pull/323) | `c7cae513` | Buyer Mobile/Web + API client; **stacked on #319**; recovery of canonical `CHECKOUT_ALREADY_PLACED` existing order must not launch a second payment | Rebase on integrated #304/#319; verify nested error contract, buyer scope, COD tracking, offline restart and no duplicate PSP |
| [#307](https://github.com/mbaliram00-wq/faltu-project/pull/307) | `1a739d90` | Payments/Ledger + Security + Data; 78-file payment migration is highest-risk change. COD-only production and YouPI advisory-only sandbox; no browser/observer bank-settlement claim | Disposable DB migrations, replay/collision and crash/retry tests, active new-checkout policy, historic Razorpay refund preservation, finance/legal sign-off for any real prepaid |
| [#324](https://github.com/mbaliram00-wq/faltu-project/pull/324) | `d98eb4a2` | Buyer Mobile + Payments; **stacked on #307**, dev-only hosted UPI, explicit pending state; integrate #319/#323 before release | Device and sandbox checks for failure after order commit, URL trust, process death, provider outage, no false `CONFIRMED` |
| [#326](https://github.com/mbaliram00-wq/faltu-project/pull/326) | `8a5dd41d` | Buyer Mobile + Security; **stacked on #324 → #307**; preserve buyer-switch/quote-scoped recovery and durable-first handoff | Tests for missing tender, previous pending order vs new quote, buyer switch, offline/storage errors and external browser failure |
| [#308](https://github.com/mbaliram00-wq/faltu-project/pull/308) | `79f9abce` (before this register edit) | QA + Product Architect; authoritative source inventory and release register, not acceptance theatre | `pnpm check:docs`, updated SHA/disposition readback, no old snapshot claimed as exact-head test |

### B. Dependency and workflow PRs

| PR | Proposed change / owner | Refinement and required evidence |
| --- | --- | --- |
| [#312](https://github.com/mbaliram00-wq/faltu-project/pull/312) | React DOM + types; Web + Mobile | Buyer-web currently declares React 19.3.1 with React DOM 18.3.1: resolve the version mismatch, then verify all React/React DOM peer graphs, web build/hydration, and Expo SDK 58 native compatibility before accepting mobile changes |
| [#309](https://github.com/mbaliram00-wq/faltu-project/pull/309) | Expo/Sentry/router/rate-limit/jose patch group; QA + Security + Mobile | Recompute lockfile after selected upgrades; test Android native startup, crash reporting, OTP/auth, limiter behavior and buyer routes |
| [#311](https://github.com/mbaliram00-wq/faltu-project/pull/311) | Vite 6 → 8 across web apps; Web + QA | Major upgrade; coordinate with #310, ensure all retained seven web apps build, public assets/base paths and environment semantics work |
| [#310](https://github.com/mbaliram00-wq/faltu-project/pull/310) | `@vitejs/plugin-react` 5 → 6; Web + QA | Rebase/test against chosen Vite version (#311), verify JSX transform, HMR and buyer web production output; do not merge independently with an incompatible Vite peer combination |
| [#318](https://github.com/mbaliram00-wq/faltu-project/pull/318) | `actions/checkout` major; DevOps + Security | Preserve pinned verified SHA and least-privilege checkout credential behavior; validate every affected workflow under actual runner |
| [#317](https://github.com/mbaliram00-wq/faltu-project/pull/317) | `actions/setup-java` major; DevOps + Android | Verify Java distribution/version, Android builds and opt-in problem-matcher behavior if required |
| [#316](https://github.com/mbaliram00-wq/faltu-project/pull/316) | `actions/setup-node` major; DevOps | Check Node 24/pnpm pin, cache, frozen lockfile and runner-version compatibility |
| [#315](https://github.com/mbaliram00-wq/faltu-project/pull/315) | `pnpm/action-setup` major; DevOps | Integrate #325's explicit pnpm `10.33.0`; verify bootstrap before action major migration |
| [#314](https://github.com/mbaliram00-wq/faltu-project/pull/314) | `actions/dependency-review-action` major; Security | v5 requires runner >=2.327.1 per PR release notes; retain required dependency checks, record actually executed audit output |
| [#313](https://github.com/mbaliram00-wq/faltu-project/pull/313) | `actions/upload-artifact` major; DevOps + QA | Confirm debug APK/test-log artifacts upload, download, retention and permissions on an allocated runner |

**Ordering and conflict ownership:** resolve #54 first, reproduce local failures in #325, then reconcile #320/#325 and validate #322. In an isolated checkout integrate #304 + #319 + stacked #323 with one writer per shared file. Then integrate #307 and its stacked #324 → #326, preserving production COD-only and bank-grounded financial truth. Independently stage #312, #309, #311+#310, and the six GitHub Actions majors (#313–#318) only after runner-backed execution. #308 records the source status and must never be counted as release validation.

**Hold conditions:** No PR can be called green from zero-step CI, a test filename, or a `mergeable=true` field. No feature or dependency PR should be merged/released until exact combined head, frozen install, `pnpm verify`, scoped tests and independent review succeed. Apply disposable `TEST_DATABASE_URL` guard for PostgreSQL integrations; run security audit against the updated lockfile, and perform Android field UAT for native/runtime changes. No real-money YouPI transactions or production prepaid rollout. The named specialists above are ownership contracts from `AGENTS.md`; no specialist runtime was invoked to produce this register.

**New sample readback (same date):** #325 CI run `45129488177`, #307 CI run `45130622489`, #318 CI run `45105153170` and #326 Mobile CI run `45130036581` all failed; explicit job-step queries for gate/mobile selected jobs returned `[]`. This supports **no executed-step evidence for the sampled jobs**; it is not a TypeScript, dependency or security test verdict.

**Local OpenCode execution:** [Eight-phase PR verification and conditional merge prompts](../qa/OPENCODE_PR_VERIFICATION_MERGE_2026-11-23.md). The prompts are instructions, not executable evidence; the status of every PR remains gated by actual tests and reviews.

## 9. New dispatch integration test remediation — 2026-11-23, local OpenCode report

The owner's OpenCode screenshot (13:54 IST) reported Node `v26.7.0`, pnpm `10.33.0`, local HEAD `c17ee298`, package build/typecheck passes, **61/3,906 failed unit tests**, **179/180 passing integration tests**, and 2 failing buyer-mobile TSX suites (14/17 files reported passing). The integration failure was `dispatch-assignment-recovery.integration.test.ts` expecting 1 reoffer but receiving 2. This is *reported local evidence*, not logs independently re-executed from GitHub; reconcile the missing TSX file disposition and obtain full failure identities.

- New [draft PR #327](https://github.com/mbaliram00-wq/faltu-project/pull/327) (`1dd86a0f6adbaf452bc837c852d06ac4fe3a6137`) narrows that global-count assertion to fixture-owned row assertions. Source inspection confirms `reofferStuckOrders` scans the shared integration DB and returns a global count; another test fixture can increase the count without duplicated offers for this order. The new test asserts exactly two unique rider offer rows, both OFFERED, no assignment and PACKED order. **This is a source-only hypothesis and fix, NOT a passing test.** Independent Dispatch + QA must run targeted and repeated full guarded PostgreSQL integration before merge.
- PRs #320/#325 lint/worktree changes and #322 AsyncStorage TSX harness still require executable verification. Do not treat local source-only diagnoses or a GitHub zero-step run as an approval.
- Release remains **BLOCKED** by #54 runner access, #154 branch governance, current local unit/TSX failures and #304/#319/#323/#307/#324/#326 unresolved checkout/payment integration. Keep YouPI production prepaid disabled.

The snapshot in section 8 enumerates the **original 20 PRs**; PR #327 is a subsequent additional draft. Refresh the PR inventory before acting.

## 10. CI verification integration candidate — 2026-11-23

- [Draft PR #328](https://github.com/mbaliram00-wq/faltu-project/pull/328) head `af93b7054a5a2638935fc24d666cc968d38ac671` is a source-level consolidation of #320 + #325 on a separate branch, **not a verified replacement or merged change**.
- It starts from #325 and retains the five workflow pnpm 10.33.0 pins, worktree lint exclusions, order repository `$queryRaw<T[]>` syntax and CI runner evidence. It adds #320's `NO_EXECUTED_STEPS` classifier, Node diagnostics tests in `pnpm verify`, the worktree regression file, CI documentation and the lessons ledger. The generated test catalog preserves #325's existing counts and includes the #320 test-file entry. The identical ESLint ignore change was not duplicated.
- The new head triggered [CI run 45140555678](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45140555678), [Security 45140555690](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45140555690) and [Mobile CI 45140555724](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45140555724). The sampled gate, integration, dependency-audit and buyer-mobile test jobs all returned **zero steps** on explicit API readback. Thus exact-head executable acceptance is absent; keep #54 open and #328 draft.
- #327's scoped dispatch integration test remains independently unverified. The reported 61 unit failures, buyer TSX failures and checkout integration conflicts remain blockers. No live prepaid, production migration, application source merge or direct master push was performed.
- **Next gates:** owner restores a runner-backed job, local approved Node/pnpm worktree reproduces failing tests, combined #328 passes `pnpm verify`/lint/docs/monorepo checks, #327 passes guarded disposable-db integration, and only then consider ordering the checkout/payment stack. Do not auto-close #320/#325 before approved validated supersession.

The original section 8 inventory predates #327 and #328: the current open-PR count was 21 before #328 was created, so it is now 22 assuming no concurrent merge/closure. Re-query GitHub before making any decisions.

## 11. Buyer-mobile TSX and governance source remediation — 2026-11-23

- [Draft PR #329](https://github.com/mbaliram00-wq/faltu-project/pull/329), head `474dd36144a580bac72ac4947a1192af00e603d7`, stacks on #322. It adds a real-English-dictionary locale mock for `a11y-labels.test.tsx` and replaces the `NetworkBanner.test.tsx` native renderer with a structural host-element accessibility/retry contract. **Source-only, not a demonstrated passing TSX run**. The structural test must not replace Android screen-reader execution.
- PR #307 also changes `NetworkBanner.test.tsx` (adds async `await render`); it will conflict with #329's approach on integration. A note was posted to PR #307 to enforce one test owner and independent device/QA verification.
- [Mobile CI run 45141600050](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45141600050) on #329 reported failure; buyer-mobile Android build job `137580681388` and buyer-mobile typecheck/test job `137580682129` both returned **zero recorded steps** on explicit readback. No pass/fail verdict about source from those jobs.
- Current `master` branch [GitHub API](https://api.github.com/repos/mbaliram00-wq/faltu-project/branches/master) reports `protected=false`, status checks off, head `196661a3`. Branch protection API failed HTTP 403 for the connected app, and rulesets API returned HTTP 403 stating the private repo requires an upgraded plan or public visibility. **Neither protection nor runner entitlement can be fixed through document/source commits.** Owner controls are required; do not make repo public without authorization.
- Local OpenCode's screenshot still reports 61 unit failures, 2 buyer-mobile TSX failures and unresolved checkout conflicts, at a local HEAD unrelated to these new GitHub branches. Obtain exact-head logs before marking any remediation ready.

A focused [Prompt 3](../qa/OPENCODE_PR_VERIFICATION_MERGE_2026-11-23.md) covers local stacked-branch TSX verification and Android TalkBack acceptance. Re-query the open-PR inventory; #329 is subsequent to the original register.

## 12. Checkout live serviceability fail-closed and orphan hold review — 2026-11-23

- PR #304 now at `a1ea7125995a674f73dd8e8b328adfb5da2fdc77`: **source-only production guard fix** in `packages/modules/cart/src/service.ts`. It rejects missing injected `assertCheckoutAllowed` via `SERVICEABILITY_GUARD_UNAVAILABLE` when `NODE_ENV=production`, preventing an accidentally unvalidated quote/checkout if the composition-root function is omitted. Two tests in `packages/modules/cart/src/cart.test.ts` cover checkout and quote with the production flag, valid pin and missing validator; the lessons ledger records the prevention rule. This was **not executed** in a local checkout.
- The real monolith branch wires `assertCheckoutAllowed` for cart and direct orders; the guard remains defense-in-depth for config drift or future wiring edits.
- Source review of PR #319 identified possible **orphan HARD stock reservation** if a keyed attempt reserves successfully but its order/claim transaction definitely rolls back: catch suppresses releases for all keyed attempts to avoid unsafe release after ambiguous COMMIT. The existing PostgreSQL claim test proves rollback of the Order INSERT, not stock reversal. It must be reconciled with operation-owned stock journal and guarded fault injection, **not a blanket release in catch**. Issue recorded as review comment on #319. No code fix claimed.
- Latest #304 exact-head CI [45143091178](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45143091178), Security [45143091003](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45143091003), and Mobile CI [45143091008](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45143091008) all failed with zero steps in sampled gate/integration/audit/mobile test jobs. These are not executable evidence or proof of source failures.
- [OpenCode Prompt 4](../qa/OPENCODE_PR_VERIFICATION_MERGE_2026-11-23.md) provides exact-head checkout and inventory fault-injection acceptance. Keep #304/#319 drafts and confirm that #323 is already merged into its parent #319; keep YouPI production prepaid disabled until local plus runner-backed, DB-guarded verification and independent review.


## 13. Local verification report collision resolved and merge gating reordered — 2026-11-23

- **Source collision:** the path `docs/qa/OPENCODE_PR_VERIFICATION_MERGE_2026-11-23.md` had two unrelated contents: an eight-phase OpenCode **runbook** (now on `master` via merged PR #308) and a local **verification evidence report** introduced in separate commit `5e86d3b89b1d68e17f4db8474ace098ba555ae63` on branch `chore/local-cleanup-sync-20261123`. The local branch now preserves the report under `docs/qa/OPENCODE_LOCAL_VERIFICATION_2026-11-23.md` and deletes only its colliding report filename; the main runbook path remains unchanged so prior PR references remain stable.
- **Evidence reconciliation:** the [separately named report](../qa/OPENCODE_LOCAL_VERIFICATION_2026-11-23.md) preserves the original top-level local `c17ee298` result (3,844 passed, 61 failed, 1 skipped of 3,906) **as a claim, not independent execution evidence**. Its file list has 19 purported failing files and claims 42 failures in `order.test.ts` and 13 in `dark-store-web/main`, implying at least **72**, not 61, if all other listed files each failed once. The per-file counts are **UNRECONCILED** pending raw Vitest JSON and exact-head rerun; **do not substitute 72 as the total**. The original local report commit and tested-source SHA are separately recorded.
- **Execution sequence updated:** runbook prompts are renumbered 1–8 and final conditional merge is **Prompt 8**, *after* mobile TSX (#329/#322), checkout serviceability/stock (#304/#319/#327), order and YouPI integration and dependency compatibility. Historical references old Prompt 7→new Prompt 3; old Prompt 8→new Prompt 4. Use targeted tests before one full `pnpm verify` on the final exact head; no acceptance is inferred from authored tests.
- **New GitHub status snapshot (23 Nov 2026):** 13 open PRs at readback. #308, #322, #325 and #328 are merged to `master`; #320 closed without merge; #329 merged into #322; #323 merged into still-open #319; #326 merged into #324 and #324 merged into still-open #307. **GitHub 'merged' for a stacked child does not establish its changes are in `master`.** Re-fetch base/head ancestry and executed checks before any new merge. Issues #54 (runner), #154 (governance) and #306 (payments) remain separate release blockers.

**Verification boundary:** This documentation reconciliation was performed from GitHub file/commit metadata only; no Node/pnpm, PostgreSQL, native Android, physical-device or financial verification was executed, and no product-source PR was merged as part of this change.
