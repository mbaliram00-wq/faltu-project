# OpenCode — Faltu PR verification, integration and conditional merge prompts

**Status:** Partial — runbook only; no test or merge evidence.
**Date:** 2026-11-23.
**Repository:** `mbaliram00-wq/faltu-project`.
**Inventory snapshot (2026-11-23):** 23 open PRs; `master` is the default branch. Re-query before each action. Inventory and exact heads change; rediscover on every invocation. See [the PR release-gates register](../audit/RELEASE_VERIFICATION_GATES_2026-11-23.md).

This is a set of **paste-ready prompts for local OpenCode**. Paste one numbered prompt into the root project's OpenCode session at a time. Begin with Prompt 1. The profiles in `.opencode/agents/` define authority; these prompts do not grant permissions. No OpenCode or specialist session was launched to produce this document.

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
B. Compare #320 and #325 file-by-file. Preserve #325's explicit Node 24 and pnpm 10.33.0 setup, preserve #320's no-executed-steps diagnostic and tests, and consolidate ESLint worktree ignores/repository lint fix once. Never disable CI, security scans or test coverage to make them green.
C. On a clean approved local checkout with Node >=24.3 and pnpm 10.33.0 run: node -v; pnpm -v; pnpm install --frozen-lockfile; pnpm build:packages; pnpm typecheck; pnpm lint; node --test scripts/diagnose-actions-run.test.mjs (only if present); pnpm test; pnpm --filter @faltu/buyer-mobile test:tsx; pnpm --filter @faltu/buyer-mobile build. Record all exit codes and exact SHA.
D. PR #325 reports 3825 passed, 80 failed, 1 skipped in one older local run. Reproduce **each** current failure by name and compare a clean master baseline in the same environment, dependency tree and fixtures. Classify real regression versus outdated source assertion, fixture/environment, flaky/race or unknown; fix the product contract when tests reveal genuine defects. No skips, blanket mocks or changing assertions merely to pass. Add tests where warranted.
E. Verify PR #322's AsyncStorage ESM inline and maxWorkers=2 against a reproduced failure; record TSX count, test semantics and memory on an 8 GiB host if available. Run repository `pnpm verify` and `pnpm check:monorepo` on the combined head. Verify all reported Green checks actually executed relevant steps.
F. Run `pnpm audit --prod --audit-level=high` on the exact lockfile and document current reachable high/critical advisories under #321; older audit totals are not current truth.

Result: either approved candidate branch/PR containing minimal verified fixes, or a precise BLOCKED report with full failure names, commands, reasons and owner actions. Do not merge merely because code has been edited. Do not change GitHub billing/protection without explicit owner action.
```

## Prompt 3 — Order checkout integration: #304 + #319 + #323

```text
Act through faltu-lead. Assign order-lifecycle-engineer to canonical order/Idempotency (single order-file writer), serviceability-marketplace-engineer for pricing/serviceability policy, commerce-fulfillment-engineer for stock validation, backend-data-engineer for approved monolith/API/DB composition, frontend-web-engineer for buyer-web, mobile-ux-engineer for buyer-mobile, test-automation-engineer for test fixtures; qa-reliability + security-reviewer review independently.

Using an isolated, permission-approved clean workspace, integrate latest #304 + #319 + stacked #323 without losing either policy contract. Read all current diffs/hunks against the target base. Do NOT simply take newest copies of server.ts, order routes/repository, cart service, checkout screen, API clients or OpenAPI.

Preserve: authoritative city/store fees and bounded surge; store-city match; open hours, radius and validated location PIN; server-priced add-ons; atomic Order + buyer-scoped idempotency claim in one PostgreSQL transaction; deterministic stock operation key; same-key/same-payload replay to the same order; changed payload conflict; new intentional action gets new key; backend 409 details.code=CHECKOUT_ALREADY_PLACED navigates buyer to existing server-owned order and never retries payment creation.

Critical policy collision: #304's new Razorpay quick-buy assumptions must NOT revive a new Razorpay checkout after #307. Production COD only; any YouPI PREPAID is isolated approved sandbox; no spoofable client price/tender/paid state. Historic Razorpay financial obligations remain intact.

Write minimal fault-injection tests for duplicate taps, simultaneous DB sessions, commit-then-lost-response, different payload with old key, fresh user intent, Redis outage, stock reserve crash/retry/compensation, repriced items, wrong city, bad/missing PIN, unavailable fee, closed store, cross-buyer account switch, buyer-web and buyer-mobile offline restoration. Preserve restaurant menu vs grocery stock semantics.

Run scoped order/cart/API tests, `pnpm --filter @faltu/buyer-web build`, `pnpm --filter @faltu/buyer-mobile build`, `pnpm --filter @faltu/buyer-mobile test:tsx`, `pnpm check:api-contract`, `pnpm check:module-boundaries`, `pnpm check:monorepo` and `pnpm verify`. With approved **disposable guarded** PostgreSQL/Redis run `pnpm test:integration`; do not run it otherwise.

Output combined-head diff, tested SHA/evidence, stock/order invariants matrix and residual risks. Leave PRs draft and unmerged if any P0 fails.
```

## Prompt 4 — YouPI sandbox and buyer recovery: #307 + #324 + #326

```text
Act through faltu-lead with payments-ledger-engineer as payment-file writer, backend-data-engineer for approved composition/Prisma seams, order-lifecycle-engineer and commerce-fulfillment-engineer as invariant reviewers, mobile-ux-engineer for buyer-mobile screen/domain behavior, frontend-web-engineer for buyer-web, test-automation-engineer for synthetic tests, data-migration-reviewer, qa-reliability and security-reviewer as independent reviewers.

First require or build an independently verified integrated base containing #304/#319/#323. Then reconcile latest #307, stacked #324 and stacked #326. Keep Faltu modular monolith and active migration chain; do not create extra gateway abstractions. Confirm actual YouPI version/runtime contract using approved isolated synthetic test provider only. docs/YOUPI_SANDBOX_TESTING.md is a test plan, not proof.

Invariants: live environment COD-only. YouPI observer/webhook HMAC/dedup inbox is advisory and NEVER confirms Payment or advances Order/fulfilment. Preserve integer-paisa checks, buyer/order/session correlation, allowlisted hosted HTTPS URL, webhook freshness/body-size/replay protection, retries across process restarts/replicas, safe failure on database unavailability, and historical Razorpay ledger/refund records. Do not erase financial liability, infer bank settlement from a success page or refund without money-out evidence.

Mobile: require explicit tender before create; durable buyer+quote-scoped pending order before opening external hosted payment; asynchronous browser/cart reconciliation must respect account switching and stale requests. A prior PAYMENT_PENDING must not block a new quote or hijack its order. Confirm COD path under offline/slow network, process death, storage denied, logout/switch, duplicate tap, new quote, browser refusal and TalkBack. Never display 'paid' without server-authoritative financial proof.

Migrations: review both YouPI SQL migrations and Prisma schema with data-migration-reviewer. Apply only to a dedicated authorized disposable database through repository-approved guards. Fault-inject repeated signed payload, conflicting delivery ID, invalid/wrong amount/currency, invalid session, timeout, order cancellation/price changes, late webhook, provider outage and response-too-large. Check no phantom stock or confirmed payment.

Execute payment domain/build/tests, buyer web/mobile builds, mobile TSX and source tests, contract/migration checks, `pnpm check:monorepo`, `pnpm verify`, guarded `pnpm test:integration` and approved synthetic provider sandbox tests. Physical low-end Android testing is a separate required gate.

Stop on any uncertainty about bank reconciliation, license, privacy, refunds or legal/commercial approval in issue #306. Production PREPAID must remain OFF. Report exact integrated SHA and independently reproduced evidence; no merge or production flag enablement before approval.
```

## Prompt 5 — Dependency queue #309–#318 (plus #312), one compatible lockfile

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

## Prompt 6 — Final release verifier and conditional PR merge (only after above passes)

```text
Act as faltu-lead, with qa-reliability and security-reviewer providing independent read-only sign-off. User requests verified PR merging, not merging blindly.

Re-fetch each open PR's current base, head SHA, draft state, dependencies, exact changed files, review decision, required status-check names and actual executed job steps/logs. Re-run relevant local validation on **the precise final integration commit** after all rebases and conflict resolutions. Do not reuse passing results from an older SHA. Record SHA, commands, exit codes, test count, Android/browser/DB artifacts and change-review approvals. Confirm serviceability/checkout, order/stock, money/ledger, auth/tenant, migrations, security supply chain, Android device and operation rollback invariants.

Hard gate for merge:
1. No P0/P1 unknown regression; clean pnpm frozen install, pnpm verify, pnpm check:monorepo, relevant app builds and guarded PostgreSQL/Redis integration pass on exact head.
2. GitHub Actions required CI/Security/Mobile jobs have allocated runners, executed meaningful steps, contain downloadable evidence and are GREEN for that head. A zero-step failure or all-skipped 'success' fails the gate. If GitHub Actions owner-side #54 persists, STOP.
3. Required reviews are approved and documented, all review conversations resolved, no secrets or unsafe migration/deployment, and #154 governance is in place or owner-signed manual equivalent is explicitly approved under repository policy. Do not remove/bypass a required check.
4. Stacked PRs are handled with correct ancestry. Merge the verified parent before retargeting/rebasing a verified child; re-run tests after any rebase or merge. Ensure integration commits preserve #304/#319/#323, then #307/#324/#326; no redundant cherry-picks or duplicated changes. #320/#325 must share one final lint/CI policy. Dependency PRs merge one compatible validated cohort at a time.
5. YouPI production prepaid remains disabled; no bank settlement/refund/payout enabling until #306 legal/finance/bank approvals and independent proof. No deployment is implied by merging a source PR.

Only when EVERY gate is met, use the repository's normal approved GitHub merge method for the **verified exact head**, without bypass, force push or deleting unrelated branches. After each merge, read back master SHA and deployed feature flags (read-only), re-run smoke/checks where supported, and record traceability. Stop immediately if master changes concurrently or an unverified condition appears.

Return a definitive table for every PR: MERGED (with merge commit and evidence) | READY FOR HUMAN APPROVAL | BLOCKED (exact failing gate) | SUPERSEDED (specific verified successor; do not auto-close without approval). Never claim successful merge without confirmed GitHub merge metadata.
```

## Minimum local command sequence after preflight

Check that `package.json` scripts still exist and that the active branch/head is expected. These commands are **instructions only**; they have not been executed as part of this runbook.

```bash
git status --short
git branch --show-current
git rev-parse HEAD
node --version
pnpm --version
opencode --version
opencode debug agents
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
pnpm check:module-boundaries
pnpm check:monorepo
pnpm verify
pnpm audit --prod --audit-level=high
```

**Database integration:** `pnpm test:integration` only after reading `scripts/test-db-guard.ts`, verifying dedicated disposable PostgreSQL/Redis and independently confirming the test URL is not production or working development data. Do not run schema deployment/seeding as part of an automated verification prompt without that guard.

**Stop-report template:** exact SHA / base / branch; local command and sanitized output; first failing step, expected versus observed; root cause *known or unknown*; affected invariants; reviewer and owner; required next action; safe rollback; PR ready/blocked decision. Keep report in a dated `docs/qa/` file and link to it from the relevant PR.

## Prompt 7 — buyer-mobile TSX exact-head remediation (#322 → #329)

```text
Act through faltu-lead. Verify current GitHub branch heads before any edits, then run mobile-platform-engineer and test-automation-engineer for the buyer-mobile TSX harness and qa-reliability for independent acceptance.

Two source-level test fixes exist in stacked draft #329 (head 474dd36144a580bac72ac4947a1192af00e603d7), based on #322:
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

## Current owner-side governance blocker

As of 2026-11-23 the GitHub repository `master` branch API returns `protected=false`, required checks disabled. Branch-protection endpoint is inaccessible to this GitHub App (HTTP 403), and rulesets endpoint explicitly responds that private repository rulesets require an eligible plan (HTTP 403). This is not fixable through a source-only PR. An owner must inspect the account plan/Actions billing, run a one-step hosted-runner smoke test with recorded logs, and establish equivalent reviewed merge controls before approving a PR. Do not silently make the repo public or disable required checks.

## Prompt 8 — exact-head checkout serviceability and inventory claim fault injection

```text
Act as faltu-lead. First inspect latest PR #304 and #319 GitHub heads, AGENTS.md, the monolith route injections, cart/order services, Prisma schema, the supported pnpm scripts and scripts/test-db-guard.ts. Do not merge.

1. Verify the new #304 fail-closed production injection check: even when serviceability_enforcement feature flag is false, absent assertCheckoutAllowed must reject both quote and cart checkout with SERVICEABILITY_GUARD_UNAVAILABLE before pricing/stock/order writes. Confirm the actual monolith has the injection and still rejects out-of-radius, closed, unapproved, wrong-city or missing-PIN cases. Review whether serviceability results are scoped to the requested store, not another nearby outlet.
2. Verify the #319 stock/idempotency ambiguity: reserveLines occurs before PostgreSQL Order INSERT/claim linkage; keyed attempts do not blindly release on exception, so a *definite rollback* could strand a HARD reservation. Do not replace that with unconditional release (a committed order may be awaiting response). Have order-lifecycle-engineer + commerce-fulfillment-engineer + backend-data-engineer design an operation-owned, durable, idempotent reconciliation after checking DB claim/order state. Include a fault injection for definite rollback and one for commit-then-response-loss, with no double decrement, double release, phantom order, stock oversell or unjustified cancellation.
3. Run exact-head package tests: pnpm --filter @faltu/modules/cart test; pnpm --filter @faltu/modules/order test; pnpm check:module-boundaries; pnpm check:api-contract; pnpm check:monorepo; pnpm verify. Run pnpm test:integration ONLY after confirming dedicated disposable TEST_DATABASE_URL with the fail-closed test-db guard and isolated Redis. Record exit codes, test totals and failure stack traces, with independent QA and Security review.
4. Compare #304 + #319 + #323 against the eventual integrated head. No merge while any required job is zero-step, the 61 reported unit failures/TSX gaps remain unclassified, or issue #54/#154 is unresolved. Keep production YouPI PREPAID disabled, do not change money/stock semantics just to silence tests.

Source-only correction committed to #304 on 2026-11-23: a1ea7125995a674f73dd8e8b328adfb5da2fdc77. Associated CI 45143091178, Security 45143091003, Mobile CI 45143091008 failed with zero sampled executed steps. This is NOT a passing test result. Re-query the head before execution.
```
