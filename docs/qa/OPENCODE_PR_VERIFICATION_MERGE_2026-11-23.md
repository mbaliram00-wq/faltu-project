# OpenCode — Faltu PR verification, integration and conditional merge prompts

**Status:** Partial — runbook only; no test or merge evidence.
**Date:** 2026-11-23.
**Repository:** `mbaliram00-wq/faltu-project`.
**PR inventory:** Dynamic — re-fetch open PRs, base/head ancestry, checks and approvals every time. At the 2026-11-23 reconciliation, 13 PRs were open; this is not an ongoing availability claim. See [the PR release-gates register](../audit/RELEASE_VERIFICATION_GATES_2026-11-23.md).

This is a set of **paste-ready prompts for local OpenCode**. Paste one numbered prompt into the root project's OpenCode session at a time. Begin with Prompt 1. The profiles in `.opencode/agents/` define authority; these prompts do not grant permissions. No OpenCode or specialist session was launched to produce this document; it does not certify local tests.

**Evidence separation:** This is the **execution runbook**. The distinct [OpenCode local verification report](./OPENCODE_LOCAL_VERIFICATION_2026-11-23.md) records the earlier reported `c17ee298` test run. Its top-level total of 61 failures contradicts the transcribed per-file counts (which imply at least 72); the per-file list is **unreconciled**, not verified. Do not use either snapshot as a current exact-head pass.

## Non-negotiable operating rules

- Only grocery/quick commerce and restaurant delivery; no booking, dine-in or unrelated services.
- Read `AGENTS.md`, applicable nested instructions, `.opencode/agent-directory.md`, `opencode.json`, `package.json`, current route mounts, Prisma schema/migrations, contracts and tests **before edits**. Code and executed exact-head tests are authoritative.
- Coordinator: `faltu-lead`; make explicit, bounded assignments. Use only specialists actually discoverable in `opencode debug agents`. Record unavailable agents/tools. Never expand permissions to work around a denial.
- One writer per overlapping file set; independent `qa-reliability` and `security-reviewer` must not self-certify the implementation. All cross-domain changes go through the monolith composition root, never sibling module imports.
- Server-owned amounts are integer paisa. Preserve canonical order state machine, `OrderEvent`, idempotency, inventory reserve/consume/release and tenant isolation. Never mark payment confirmed from a browser, notification, UTR, advisory webhook or unsupported bank record.
- No live YouPI money, production migrations, payout/refund simulation, weakening security gates, no arbitrary destructive seed, no direct pushes/force pushes to `master`. Keep YouPI prepaid production disabled. The historical Razorpay refund/ledger obligations stay accessible.
- Every check log must include **revision, working directory, exact command, exit code, test counts, artifacts, date/time and sanitised failure excerpt**. A test written is not a test run. An Actions job with `steps: []` is **not verified**, regardless of GitHub's status label.
- Use only a **guard-validated disposable** `TEST_DATABASE_URL` distinct from `DATABASE_URL`. Review `scripts/test-db-guard.ts` and exact database commands. Never paste raw connection strings/secrets into artifacts or comments.
- Keep `master` unchanged until all merge gates pass; work on existing PR branches or a bounded dedicated integration branch. Stop on unexpected dirty working tree. Check each head again before every merge.

## Execution order and source-status check

**Run prompts 1 → 8 in document order. Prompt 8 (merge) is LAST and only eligible after all preceding independent gates.** Historical links/comments to the earlier numbering map: old 7→new 3 (TSX); old 8→new 4 (checkout/inventory); old 3→new 5 (order integration); old 4→new 6 (YouPI); old 5→new 7 (dependencies); old 6→new 8 (merge).

At the 2026-11-23 GitHub readback: #308, #322, #325, #328 were merged into `master`; #320 was closed **without** a merge; #329 was merged into #322; #323 was merged into the still-open #319 parent; #326 into #324 and #324 into still-open #307. **A stacked PR marked merged is not automatically in `master`.** Verify ancestry and final target before applying patches or declaring release acceptance. #304, #319, #307 and #327 remained open. New statuses supersede this snapshot.

| Phase | Purpose | Exit condition |
| --- | --- | --- |
| 1 | Access, current graph, ownership and source authority | Exact SHAs, actual tools, constraints |
| 2 | CI/runner, lint and unit-failure evidence | Executable steps and traceable failure identities |
| 3 | Buyer-mobile TSX reliability | All suites accounted for, native/device gap explicit |
| 4 | Checkout serviceability, inventory and dispatch fault injection | Guarded PostgreSQL/Redis evidence; no orphan stock |
| 5 | #304/#319/#323 order integration | One verified integrated head, no duplicated child commits |
| 6 | #307/#324/#326 YouPI sandbox integration | COD-only live, bank/ledger authority not inferred |
| 7 | Dependency upgrade compatibility | Separate compatible cohorts and full lockfile verification |
| 8 | **Independent final sign-off and conditional merge** | Exact-head green executed checks and policy approval |

## Local command reference — staged verification

Run **Prompt 1** before commands. Validate each script against the checked-out `package.json`, use the correct Node >=24.3/pnpm >=10.33 combination, and record SHA, dirty state, exit code, test counts and peak memory. Do **not** run the full `pnpm verify` repeatedly after each narrow fix on an 8 GiB host; run targeted tests first and **one full verify on each final integrated commit** (again after any rebase/merge that changes the head).

```bash
git status --short
git branch --show-current
git rev-parse HEAD
node --version
pnpm --version
opencode --version
opencode debug agents
pnpm install --frozen-lockfile
pnpm --filter @faltu/modules/cart test
pnpm --filter @faltu/modules/order test
pnpm --filter @faltu/modules/payment test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-web build
pnpm check:api-contract
pnpm check:module-boundaries
pnpm check:migration-chains
pnpm check:monorepo
pnpm audit --prod --audit-level=high
```

On the final reconciled head, independently run `pnpm verify` (which includes package build, root typecheck, covered unit tests, mobile TSX, lint, app builds and repository gates). This does not replace the application- or device-specific checks.

**Database integration:** `pnpm test:integration` only after reading `scripts/test-db-guard.ts`, verifying a dedicated disposable `TEST_DATABASE_URL` distinct from `DATABASE_URL` and isolated Redis. No production or working-development database, destructive seed or schema reset.

**Stop-report template:** exact SHA/base/branch; commands and sanitized logs; first failure and expected-versus-observed; root cause known/unknown; affected invariants; owner, independent reviewer, safe rollback, next action and PR decision.

## Current owner-side governance blocker

As of 2026-11-23 the GitHub repository `master` branch API returns `protected=false`, required checks disabled. Branch-protection endpoint is inaccessible to this GitHub App (HTTP 403), and rulesets endpoint explicitly responds that private repository rulesets require an eligible plan (HTTP 403). This is not fixable through a source-only PR. An owner must inspect the account plan/Actions billing, run a one-step hosted-runner smoke test with recorded logs, and establish equivalent reviewed merge controls before approving a PR. Do not silently make the repo public or disable required checks.

## Prompt 1 — `faltu-lead`: repository preflight, PR graph and specialist ownership

```text
Act as Faltu's accountable engineering lead. Execute a fresh, read-only preflight before touching code.

1. Verify GitHub access to mbaliram00-wq/faltu-project. Read AGENTS.md and all applicable nested instructions; verify opencode --version, opencode debug agents, opencode.json permission boundaries and actual agent availability. Do NOT assume a specialist can run because a profile exists. Inspect the current branch, HEAD, git status, default branch, pnpm-workspace, package engines/scripts, repository routes, Prisma schema/migrations and relevant tests.
2. List every open PR from GitHub; for each record number, title, draft, base and head branch/SHA, file changes, review status, mergeability, actual check execution and exact blocker. Inspect the open-PR release register in docs/audit/RELEASE_VERIFICATION_GATES_2026-11-23.md, but refresh stale entries.
3. Reconstruct dependencies: #304 pricing + #319 atomic order/idempotency → #323 buyer recovery; #307 YouPI backend → #324 mobile sandbox → #326 recovery; #320 + #325 overlap lint/workflow; #322 fixes TSX test config; #310 + #311 share Vite/lockfile; #309 + #312 share Expo/React lockfile; #313-318 share GitHub Actions YAML with #325.
4. Assign exactly one file writer per seam: devops-observability for read-only CI diagnosis (use an approved implementation owner for workflow edits); test-automation-engineer for tests; order-lifecycle-engineer, serviceability-marketplace-engineer, commerce-fulfillment-engineer, payments-ledger-engineer, backend-data-engineer, mobile-ux-engineer, frontend-web-engineer and mobile-platform-engineer only as their paths require. qa-reliability and security-reviewer independently validate. data-migration-reviewer reads payment migration plans.
5. Produce a table: PR | SHA | dependencies | owning writer | independent reviewer | risk | executable gate | decision. Identify each shared file and designate its single integrator. No merges in this phase.

Deliverable: dated preflight and risk register with GitHub links and exact SHAs; distinguish observed, authored, executed, blocked and unknown. If tool access is missing, say so and stop the affected task instead of guessing.
```

## Prompt 2 — CI/DevOps and Test Automation: P0 blocker recovery (#54, #320, #325, #322)

```text
Act through faltu-lead with an approved workflow-code writer, devops-observability (read-only), test-automation-engineer, mobile-platform-engineer (for native tests), qa-reliability and security-reviewer.

Goal: make verification executable and trustworthy before any money/order PR merge. Read issues #54, #154, #321 and PRs #320, #325, #322 at their latest exact heads. Reproduce, do not copy historic conclusions.

A. From the GitHub Actions Jobs API collect runner_id/name, step count, check conclusion and logs for representative exact-head CI, Mobile CI and Security jobs. If runner_id is zero, steps are empty and logs unavailable, classify the failure as pre-execution/runner-policy UNKNOWN ROOT CAUSE. Owner must check Settings > Actions > General, repository/account billing/spending, permissions, hosted-runner eligibility and failed-job UI annotation. Do not claim YAML or code causes without executed logs. Request an owner-run minimal one-step smoke on a hosted runner; require nonzero runner assignment, actual steps and downloadable logs.
B. #328 and #325 are already merged to master at the dated snapshot; #320 was closed unmerged. Compare their changes with live master and confirm the pnpm setup, zero-executed-steps diagnostics, lint worktree ignores and repo lint fixes are present **exactly once**. Do not re-cherry-pick a closed PR or weaken CI/security/coverage to make it green.
C. On a clean approved local checkout with Node >=24.3 and pnpm 10.33.0 run: node -v; pnpm -v; pnpm install --frozen-lockfile; pnpm build:packages; pnpm typecheck; pnpm lint; node --test scripts/diagnose-actions-run.test.mjs (only if present); pnpm test; pnpm --filter @faltu/buyer-mobile test:tsx; pnpm --filter @faltu/buyer-mobile build. Record all exit codes and exact SHA.
D. An older #325 report claimed 3825 passed, 80 failed, 1 skipped. The later local `c17ee298` report claimed 3844 passed, 61 failed and 1 skipped among 3906 tests, but its per-file failure counts contradict that total. Retrieve raw Vitest JSON before using either file breakdown.  Reproduce **each** current failure by name and compare a clean master baseline in the same environment, dependency tree and fixtures. Classify real regression versus outdated source assertion, fixture/environment, flaky/race or unknown; fix the product contract when tests reveal genuine defects. No skips, blanket mocks or changing assertions merely to pass. Add tests where warranted.
E. #322 (and its #329 stacked child) has merged at the dated snapshot. Verify the actual installed AsyncStorage ESM inline and maxWorkers=2 against a reproduced failure; record TSX count, test semantics and memory on an 8 GiB host if available. Run repository `pnpm verify` and `pnpm check:monorepo` on the combined head. Verify all reported Green checks actually executed relevant steps.
F. Run `pnpm audit --prod --audit-level=high` on the exact lockfile and document current reachable high/critical advisories under #321; older audit totals are not current truth.

Result: either approved candidate branch/PR containing minimal verified fixes, or a precise BLOCKED report with full failure names, commands, reasons and owner actions. Do not merge merely because code has been edited. Do not change GitHub billing/protection without explicit owner action.
```

## Prompt 3 — buyer-mobile TSX exact-head remediation (#322 → #329)

```text
Act through faltu-lead. Verify current GitHub branch heads before any edits, then run mobile-platform-engineer and test-automation-engineer for the buyer-mobile TSX harness and qa-reliability for independent acceptance.

Two source-level test fixes were authored in #329 (head 474dd36144a580bac72ac4947a1192af00e603d7), merged into #322, which was merged into master at the dated snapshot. Re-read exact target-head files before concluding they are present:
- a11y-labels.test.tsx: mock LocaleProvider using the real English dictionary for EmptyStateView's new useLocale hook, rather than leaving it without React context.
- components/NetworkBanner.test.tsx: replace brittle native-renderer dependency in happy-dom Vitest with host-element assertions for error/slow alerts, retry callbacks, live-region politeness and no-control/online states.
These have NOT been run locally by the GitHub reviewer, and the structural banner test is NOT physical Android acceptance.

On an approved, clean, isolated checkout: record git SHA/status, Node/pnpm and dependency versions; pnpm install --frozen-lockfile; run:
pnpm --filter @faltu/buyer-mobile exec vitest run --config vitest.tsx.config.ts src/components/NetworkBanner.test.tsx src/a11y-labels.test.tsx
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
pnpm check:monorepo
pnpm verify

Record actual suite/file counts and full error stacks (prior report said 14 of 17 files passed and two failed, leaving one unaccounted for). Compare exact test totals with clean #322 and master baselines and review whether the component-native behavior still needs additional integration coverage. Run existing Maestro/Android TalkBack checks on an unlocked eligible device for both online/unreachable retry and localized empty-state labels, including Hindi/Bhojpuri and large fonts. Never call a static-tree check a native rendering pass.

PR #307 also edits NetworkBanner.test.tsx (await render); reconcile that hunk with #329 under a single test owner when integrating checkout/payments. Do not blindly preserve both incompatible approaches. No production prepaid, CI bypass or merge pending #54, #154 and full verification.

Output SHA, commands, exit codes, failure names, changed-file diff, exact-head approvals and remaining blockers.
```

## Prompt 4 — exact-head checkout serviceability and inventory claim fault injection

```text
Act as faltu-lead. First inspect latest PR #304 and #319 GitHub heads, AGENTS.md, the monolith route injections, cart/order services, Prisma schema, the supported pnpm scripts and scripts/test-db-guard.ts. Do not merge.

1. Verify the new #304 fail-closed production injection check: even when serviceability_enforcement feature flag is false, absent assertCheckoutAllowed must reject both quote and cart checkout with SERVICEABILITY_GUARD_UNAVAILABLE before city-fee lookup, quote creation or order persistence. Note: earlier stock reads or cart trimming can occur in the current preparation flow; test that separately. Confirm the actual monolith has the injection and still rejects out-of-radius, closed, unapproved, wrong-city or missing-PIN cases. Review whether serviceability results are scoped to the requested store, not another nearby outlet.
2. Verify the #319 stock/idempotency ambiguity: reserveLines occurs before PostgreSQL Order INSERT/claim linkage; keyed attempts do not blindly release on exception, so a *definite rollback* could strand a HARD reservation. Do not replace that with unconditional release (a committed order may be awaiting response). Have order-lifecycle-engineer + commerce-fulfillment-engineer + backend-data-engineer design an operation-owned, durable, idempotent reconciliation after checking DB claim/order state. Include a fault injection for definite rollback and one for commit-then-response-loss, with no double decrement, double release, phantom order, stock oversell or unjustified cancellation.
3. Verify open draft #327 on its current exact head with guarded disposable PostgreSQL: reofferStuckOrders is a global sweep, so do not treat a second eligible fixture as a duplicate offer for one order. Assert exact fixture-owned rider offer rows, unique riders, no invalid assignment and PACKED state. Run the targeted dispatch recovery integration file plus repeated full integration against isolated fixtures, and investigate any duplicate for the same orderId as a possible production defect. This source-only test correction is NOT passing evidence.
4. Run exact-head package tests: pnpm --filter @faltu/modules/cart test; pnpm --filter @faltu/modules/order test; pnpm check:module-boundaries; pnpm check:api-contract; pnpm check:monorepo; pnpm verify. Run pnpm test:integration ONLY after confirming dedicated disposable TEST_DATABASE_URL with the fail-closed test-db guard and isolated Redis. Record exit codes, test totals and failure stack traces, with independent QA and Security review.
5. Compare #304 + #319 + #323 against the eventual integrated head. No merge while any required job is zero-step, the 61 reported unit failures/TSX gaps remain unclassified, or issue #54/#154 is unresolved. Keep production YouPI PREPAID disabled, do not change money/stock semantics just to silence tests.

Source-only correction committed to #304 on 2026-11-23: a1ea7125995a674f73dd8e8b328adfb5da2fdc77. Associated CI 45143091178, Security 45143091003, Mobile CI 45143091008 failed with zero sampled executed steps. This is NOT a passing test result. Re-query the head before execution.
```

## Prompt 5 — Order checkout integration: #304 + #319 + #323

```text
Act through faltu-lead. Assign order-lifecycle-engineer to canonical order/Idempotency (single order-file writer), serviceability-marketplace-engineer for pricing/serviceability policy, commerce-fulfillment-engineer for stock validation, backend-data-engineer for approved monolith/API/DB composition, frontend-web-engineer for buyer-web, mobile-ux-engineer for buyer-mobile, test-automation-engineer for test fixtures; qa-reliability + security-reviewer review independently.

Using an isolated, permission-approved clean workspace, integrate latest #304 and #319 without losing either policy contract. #323 was already merged to parent #319 at the dated snapshot; verify the merged child's ancestry/content rather than cherry-picking it again. Read all current diffs/hunks against the target base. Do NOT simply take newest copies of server.ts, order routes/repository, cart service, checkout screen, API clients or OpenAPI.

Preserve: authoritative city/store fees and bounded surge; store-city match; open hours, radius and validated location PIN; server-priced add-ons; atomic Order + buyer-scoped idempotency claim in one PostgreSQL transaction; deterministic stock operation key; same-key/same-payload replay to the same order; changed payload conflict; new intentional action gets new key; backend 409 details.code=CHECKOUT_ALREADY_PLACED navigates buyer to existing server-owned order and never retries payment creation.

Critical policy collision: #304's new Razorpay quick-buy assumptions must NOT revive a new Razorpay checkout after #307. Production COD only; any YouPI PREPAID is isolated approved sandbox; no spoofable client price/tender/paid state. Historic Razorpay financial obligations remain intact.

Write minimal fault-injection tests for duplicate taps, simultaneous DB sessions, commit-then-lost-response, different payload with old key, fresh user intent, Redis outage, stock reserve crash/retry/compensation, repriced items, wrong city, bad/missing PIN, unavailable fee, closed store, cross-buyer account switch, buyer-web and buyer-mobile offline restoration. Preserve restaurant menu vs grocery stock semantics.

Run scoped order/cart/API tests, `pnpm --filter @faltu/buyer-web build`, `pnpm --filter @faltu/buyer-mobile build`, `pnpm --filter @faltu/buyer-mobile test:tsx`, `pnpm check:api-contract`, `pnpm check:module-boundaries`, `pnpm check:monorepo` and `pnpm verify`. With approved **disposable guarded** PostgreSQL/Redis run `pnpm test:integration`; do not run it otherwise.

Output combined-head diff, tested SHA/evidence, stock/order invariants matrix and residual risks. Leave PRs draft and unmerged if any P0 fails.
```

## Prompt 6 — YouPI sandbox and buyer recovery: #307 + #324 + #326

```text
Act through faltu-lead with payments-ledger-engineer as payment-file writer, backend-data-engineer for approved composition/Prisma seams, order-lifecycle-engineer and commerce-fulfillment-engineer as invariant reviewers, mobile-ux-engineer for buyer-mobile screen/domain behavior, frontend-web-engineer for buyer-web, test-automation-engineer for synthetic tests, data-migration-reviewer, qa-reliability and security-reviewer as independent reviewers.

First require or build an independently verified integrated base containing #304/#319 and the #323 child. Then reconcile latest #307; #326 was merged into #324, and #324 into #307 at the dated snapshot. Verify that nested ancestry and final content, not a duplicate cherry-pick. Keep Faltu modular monolith and active migration chain; do not create extra gateway abstractions. Confirm actual YouPI version/runtime contract using approved isolated synthetic test provider only. docs/YOUPI_SANDBOX_TESTING.md is a test plan, not proof.

Invariants: live environment COD-only. YouPI observer/webhook HMAC/dedup inbox is advisory and NEVER confirms Payment or advances Order/fulfilment. Preserve integer-paisa checks, buyer/order/session correlation, allowlisted hosted HTTPS URL, webhook freshness/body-size/replay protection, retries across process restarts/replicas, safe failure on database unavailability, and historical Razorpay ledger/refund records. Do not erase financial liability, infer bank settlement from a success page or refund without money-out evidence.

Mobile: require explicit tender before create; durable buyer+quote-scoped pending order before opening external hosted payment; asynchronous browser/cart reconciliation must respect account switching and stale requests. A prior PAYMENT_PENDING must not block a new quote or hijack its order. Confirm COD path under offline/slow network, process death, storage denied, logout/switch, duplicate tap, new quote, browser refusal and TalkBack. Never display 'paid' without server-authoritative financial proof.

Migrations: review both YouPI SQL migrations and Prisma schema with data-migration-reviewer. Apply only to a dedicated authorized disposable database through repository-approved guards. Fault-inject repeated signed payload, conflicting delivery ID, invalid/wrong amount/currency, invalid session, timeout, order cancellation/price changes, late webhook, provider outage and response-too-large. Check no phantom stock or confirmed payment.

Execute payment domain/build/tests, buyer web/mobile builds, mobile TSX and source tests, contract/migration checks, `pnpm check:monorepo`, `pnpm verify`, guarded `pnpm test:integration` and approved synthetic provider sandbox tests. Physical low-end Android testing is a separate required gate.

Stop on any uncertainty about bank reconciliation, license, privacy, refunds or legal/commercial approval in issue #306. Production PREPAID must remain OFF. Report exact integrated SHA and independently reproduced evidence; no merge or production flag enablement before approval.
```

## Prompt 7 — Dependency queue #309–#318 (plus #312), one compatible lockfile

```text
Act through faltu-lead with mobile-platform-engineer, frontend-web-engineer, backend-data-engineer, DevOps workflow writer and security-reviewer; qa-reliability independently verifies. Work only after the core test harness is executable.

Inventory ten open Dependabot PRs (#309–#318). Do not mass-merge unrelated majors or accept a generated lockfile as build evidence. Use clean separate worktrees/branches with no overlapping writers:
- #312: buyer-web React 19.3.1 currently paired with React DOM 18.3.1. Choose a peer-compatible web/mobile/Expo graph; validate React DOM/types and native Expo React Native dependencies, plus render/build/hydration on buyer-web.
- #309: grouped Expo/Sentry/router/rate-limit/jose; review Android startup, permissions, crash reporting, auth/session/rate-limit behavior and frozen lockfile; split only if the dependency and test graph demands it.
- #310 + #311: plugin-react 5→6 and Vite 6→8; integrate as one compatibility candidate; build/test seven retained web apps, validate static assets, environment behavior, HMR and browser flows.
- #313–#318: six GitHub Actions major upgrades; reconcile shared YAML with #325's explicit pnpm version. Verify action SHA provenance, runner minimum versions, setup-node/JDK/pnpm, checkout credential safety, dependency-review execution and Android APK artifact upload/download. #314 release notes require runner v2.327.1+.
- #321 is a separate production dependency advisory triage; do not claim historical counts are current or simply bump Expo/Prisma/React to silence advisories.

After each bounded candidate: clean frozen install, affected targeted tests/builds, `pnpm check:monorepo`, `pnpm verify`, current lockfile audit, runner-backed CI/Security/Mobile; add physical Android acceptance for native changes. Capture dependency-tree and lockfile diff. Recommend MERGE or HOLD individually, not by Dependabot group size.
```

## Prompt 8 — Final release verifier and conditional PR merge (only after above passes)

```text
Act as faltu-lead, with qa-reliability and security-reviewer providing independent read-only sign-off. User requests verified PR merging, not merging blindly.

Re-fetch each open PR's current base, head SHA, draft state, dependencies, exact changed files, review decision, required status-check names and actual executed job steps/logs. Re-run relevant local validation on **the precise final integration commit** after all rebases and conflict resolutions. Do not reuse passing results from an older SHA. Record SHA, commands, exit codes, test count, Android/browser/DB artifacts and change-review approvals. Confirm serviceability/checkout, order/stock, money/ledger, auth/tenant, migrations, security supply chain, Android device and operation rollback invariants.

Hard gate for merge:
1. No P0/P1 unknown regression; clean pnpm frozen install, pnpm verify, pnpm check:monorepo, relevant app builds and guarded PostgreSQL/Redis integration pass on exact head.
2. GitHub Actions required CI/Security/Mobile jobs have allocated runners, executed meaningful steps, contain downloadable evidence and are GREEN for that head. A zero-step failure or all-skipped 'success' fails the gate. If GitHub Actions owner-side #54 persists, STOP.
3. Required reviews are approved and documented, all review conversations resolved, no secrets or unsafe migration/deployment, and #154 governance is in place or owner-signed manual equivalent is explicitly approved under repository policy. Do not remove/bypass a required check.
4. Stacked PRs are handled with correct ancestry. Children already merged into parent branches (#323→#319, #326→#324→#307 at dated readback) must **not** be cherry-picked or merged again. For any still-open child, merge its verified parent first, then retarget and re-run tests. Ensure integrated commits preserve #304/#319/#323, then #307/#324/#326; no duplicated changes. #328 is the already-merged combined lint/CI candidate for #320/#325: verify final master policy. Dependency PRs merge one compatible validated cohort at a time.
5. YouPI production prepaid remains disabled; no bank settlement/refund/payout enabling until #306 legal/finance/bank approvals and independent proof. No deployment is implied by merging a source PR.

Only when EVERY gate is met, use the repository's normal approved GitHub merge method for the **verified exact head**, without bypass, force push or deleting unrelated branches. After each merge, read back master SHA and deployed feature flags (read-only), re-run smoke/checks where supported, and record traceability. Stop immediately if master changes concurrently or an unverified condition appears.

Return a definitive table for every PR: MERGED_TO_MASTER (with merge commit and exact-head evidence) | MERGED_TO_PARENT (base ref, SHA, ancestry) | READY FOR HUMAN APPROVAL | BLOCKED (exact failing gate) | SUPERSEDED (specific verified successor; do not auto-close without approval). Never claim successful merge without confirmed GitHub merge metadata.
```

