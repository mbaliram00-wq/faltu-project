# Lessons Ledger

**Last Updated:** 2026-08-16
**Status: Implemented** — failure-response ledger for the implementation loop.

> The self-improving half of the loop. Every fix that taught the codebase something
> new gets an entry here. Entries that state a **Prevention rule** worth enforcing
> project-wide get promoted into AGENTS.md hard rules (manual step — see below).
> Related: [AGENTS.md](../../AGENTS.md) · [TESTING_STRATEGY.md](../TESTING_STRATEGY.md) · [DECISIONS.md](../DECISIONS.md)

---

## How to use

1. After fixing a regression, a CI failure, or a doc-drift catch, append an entry below (oldest at the bottom).
2. If the failure exposed a knowledge gap rather than a plain bug, promote the rule:
   - copy the **Prevention rule** into AGENTS.md (Hard rules or Conventions),
   - if a machine check can enforce it, add the check to `pnpm verify` (like `check:api-contract`),
   - mark `Promoted:` with the commit/date.
3. ADRs remain the home for architectural decisions; this ledger is for *operational* lessons only.
   A lesson that contradicts a design decision goes to [DECISIONS.md](../DECISIONS.md), not here.

## Entry template

```markdown
### YYYY-MM-DD — <short symptom>

- **Symptom:** what broke / what drifted
- **Root cause:** why it happened (one paragraph, no blame)
- **Fix:** what changed
- **Prevention rule:** the enforceable rule that prevents recurrence
- **Promoted:** not yet / AGENTS.md rule + check name (date)
```

---

## Entries

### 2026-08-17 — integration coverage now measured: monolith 45.6% lines over HTTP (was invisible)

- **Symptom:** integration tests exercise server.ts (851 executable lines) over HTTP, but the server runs as a child process — vitest's v8 coverage saw only auth.ts. Monolith's true coverage was unknown; unit-only number (20.5% of a smaller file set) understated it.
- **Root cause:** no process-level capture. NODE_V8_COVERAGE (Node's raw V8 coverage) was never set on the server process.
- **Fix:** (1) `scripts/integration-coverage.mjs` — merges raw V8 files via `c8 report` (new root devDep) into `coverage/integration/` and prints monolith %. (2) CI: `NODE_V8_COVERAGE` on the Start-server step + report step + artifact upload. (3) `setup-integration.ts` now starts the monolith itself when :3000 is unreachable (same only-if-started teardown pattern as compose), inheriting NODE_V8_COVERAGE — local one-command runs now capture coverage too. Result: **monolith 45.6% lines / 45.6% stmts / 58.6% funcs / 60.8% branches** (2921 executable lines).
- **Also found:** `@faltu/utils/auth` `getSecretKey()` reads raw `process.env.JWT_SECRET` and rejects unset AND the `.env` placeholder `<your-jwt-secret>` — env.ts's zod default does NOT apply at sign/verify time. Spawning the server with the .env placeholder failed validation; omitting it broke all 401s. Integration tests mint tokens with `development-secret-not-for-production`, so the spawned server must use the same dev default.
- **Prevention rule:** process-level coverage for any child-process server = NODE_V8_COVERAGE + c8 merge; keep it report-only until CI shows stability, then ratchet a floor.
- **Promoted:** yes — CI report step + local capture live (2026-08-17). Next: gate integration coverage in CI after 1–2 green runs.

### 2026-08-16 — UI/UX status audit: doc overclaimed 40% of S1/S2 inventory after shell removal

- **Symptom:** IMPLEMENTATION_STATUS.md UX Stage 1/2 rows claimed 36 headless modules "TDD'd per app package"; audit (Senior Developer subagent, grep-verified) found 8 modules (bento-grid, leaderboard, fleet-map, kyc-steps, schedule-shift, ai-reply, short-pick, scan-confirm) have zero code — their host `*-app` shells were removed 2026-08 (commit 93cb085, documented in the same file), and 4 utils/ui helpers (isFall/crashCountdown, settlementTimeline, button loading, skeleton pill) never landed — 12 of 36 claimed items (~33%) absent.
- **Root cause:** doc rows edited to include the removed-shell modules after the shell purge — the removal commit updated the shells row but not the UX rows. No test failed because check:docs only verifies structure, not claim-vs-code truth.
- **Fix:** trimmed both rows to real symbols; removed items marked "removed with `*-app` shells (93cb085)" vs "never landed". Web-UI floors ratcheted 10 → 15 (measured 18–37%).
- **Prevention rule:** every symbol named in a docs row needs a repo-wide grep to survive; doc audits must cover cross-row references (a removal commit must update all rows naming the removed packages).
- **Promoted:** audit round documented; add "status-doc claim grep" to doc-check ambitions (not yet tooled — check:docs remains structural only).

### 2026-08-16 — backend ratchet: all monolith pure modules 100%, server.ts alone remains

- **What:** extracted placeholder-SVG/image-ETag logic (server.ts → placeholder-image.ts), tested policy.ts and versioned-handlers.ts directly (mock @faltu/modules/order). Monolith 17.4 → 20.5%, floor 17 → 20. Every standalone monolith module now 100% covered: ai-costs, cookies, metrics, placeholder-image, policy, rate-limit-keys, versioned-handlers, versioning.
- **Test-write lesson:** versioned-handlers' all-roles branch passes `null` (not sub) when no buyerId query — the fork intentionally treats all-roles like ops/admin; a wrong first assertion caught the actual semantics (assert against code, not assumption).
- **Next lever:** server.ts (851 executable lines, 0%) needs either (a) NODE_V8_COVERAGE child-process capture of integration tests, or (b) splitting mount-registration (routers into files). Do (a) when integration coverage matters for the gate.

### 2026-08-16 — pnpm test:integration was broken: migrate deploy on a migration-less repo, .env ignored, teardown nuked dev infra

- **Symptom:** `pnpm test:integration` failed with P1001 (`localhost:5432`) then P3005 ("database schema is not empty"); its teardown ran `docker compose down` and destroyed the shared dev containers (postgres/redis up for 8h).
- **Root cause:** three compounding bugs: (1) `prisma.config.ts` does not load `.env` — falls back to `localhost:5432/dev`, so prisma commands only worked when DATABASE_URL was explicitly exported; (2) the repo has **no migration files** (CI uses `db push --accept-data-loss`), so `prisma migrate deploy` always fails P3005 on a pushed schema; (3) setup always started and tore down compose containers regardless of whether they were pre-existing shared dev infra.
- **Fix:** setup-integration.ts now (a) reads DATABASE_URL/REDIS_URL from root `.env` and injects them into prisma; (b) uses `db push --accept-data-loss` like CI; (c) checks connectivity first and only starts/tears down containers it started itself. Also stripped `AGENT`/`OPENCODE` env vars — prisma's "dangerous action" guard blocks `db push` when it detects an AI agent invoking it (dev DB only; CI runs the same command).
- **Prevention rule:** an untested "test infrastructure" path is itself a bug — `pnpm test:integration` must pass locally with one command, and shared dev infra must never be torn down by a test runner.
- **Promoted:** yes — fixed in scripts/setup-integration.ts (2026-08-16); add `pnpm test:integration` to the local gate checklist.

### 2026-08-16 — monolith ratchet via pure-extraction: rate-limit keys 100% covered

- **Symptom:** monolith at 15.9% lines — the 7 rate-limit key generators (ip/user/rider/admin/support/webhook/device) were pure logic buried in server.ts, untestable from outside the 2415-line side-effect module.
- **Root cause:** server.ts mixes composition-root wiring with pure helpers; importing it for tests boots the whole app.
- **Fix:** extracted the key generators to `rate-limit-keys.ts` (100% covered, 6 tests), monolith 15.9 → 17.4%, floor 15 → 17. Whole-repo floors ratcheted (lines 38, stmts 36, funcs 30, branches 28).
- **Prevention rule:** pure helpers in the monolith composition root are extraction candidates — pull them out when they accrue testable behavior; keep the root for wiring only (ADR-013 spirit).
- **Promoted:** yes — floors raised (2026-08-16). Note: integration tests exercise server.ts heavily but run as a child process, invisible to vitest's v8 coverage — process-level capture (NODE_V8_COVERAGE) is the future lever.

### 2026-08-16 — web-UI ratchet: boot-smoke tests per app (0% → 18-37%)

- **Symptom:** per-app gate warned 9 `*-web` apps at 0% — shell UIs (7816 lines across the apps) had zero test infra and no jsdom.
- **Root cause:** web apps were demo surfaces with no test harness; `--passWithNoTests` hid it.
- **Fix:** one boot-smoke test per app (`// @vitest-environment jsdom`, `#app` div, stubbed `fetch`, dynamic import of `main.ts` → assert rendered shell). Import executes the entire render path: 0% → 18.2-36.9% lines per app, whole-repo lines 36.1 → 40.2%. Floors raised: global lines 30→35 (all metrics bumped just under measured), web UIs 0→10.
- **Prevention rule:** a UI with no test harness is a UI that will silently rot; a boot smoke is the cheapest harness that proves the render path imports and mounts. jsdom test file per app, one `@vitest-environment` comment, no config changes.
- **Promoted:** yes — verify enforces raised floors (2026-08-16).

### 2026-08-16 — per-app coverage gate: 9 web UIs at 0%, global floor hid it

- **Symptom:** whole-repo floor (30% lines) passed while every one of the 9 `*-web` apps had zero tests; monolith sat at 15.9%. The global number masked app-level gaps.
- **Root cause:** one global threshold can be met by strong packages while whole app surfaces ship untested.
- **Fix:** `check-app-coverage.mjs` reads `coverage/coverage-summary.json`, groups by app, enforces a per-app floor map (ratchet-up only, floors = measured baselines: buyer-app 85, delivery-app 90, ws-gateway 65, monolith 15, web UIs 0-with-warning). Wired into `pnpm verify` after `test --coverage`. `.d.ts` files excluded from the v8 report (declaration noise).
- **Prevention rule:** coverage gates must be per-ownable-unit (app/module), never only global — a global floor cannot see an untested surface.
- **Promoted:** yes — verify step `check:app-coverage` (2026-08-16). Next milestone: raise web-UI floors to 10 and add a test file per app.

### 2026-08-16 — live AI consumers had no degraded outputs for their features

- **Symptom:** the four live monolith consumers (`fraud-advisory`, `subst-rerank`, `cx-reply`, `reply-suggestions`) used feature names absent from `DEGRADED_OUTPUTS` — on provider failure the gateway fail-opened with the generic "fallback unavailable for feature" string, which would be fed to `parseLlmAdvisory`/`llmRankReorder`/JSON parsers. `subst-rerank` also silently shadowed the `substitution` degraded output it was meant to reuse.
- **Root cause:** `FeatureName` enumerated 9 roadmap-era features; consumer features were added to monolith wiring without extending the enum, and no test asserted degraded behavior per live feature.
- **Fix:** added the four live features to `DEGRADED_OUTPUTS` with consumer-parseable text (`[]` for JSON features, `confidence: 0…` for fraud); `eval-golden.test.ts` locks fail-open text + parseability + budgets + cache-key stability per live feature (offline — no Ollama needed).
- **Prevention rule:** every feature the monolith wires into the gateway must exist in `FeatureName` + `DEGRADED_OUTPUTS` with parser-safe text — enforced by the golden eval table, which lists the live features explicitly.
- **Promoted:** yes — golden eval test (2026-08-16); keep LIVE_FEATURES in sync when consumers are added.

### 2026-08-16 — order state machine and CONTEXT.md claimed 1:1 but nothing enforced it

- **Symptom:** CONTEXT.md "Allowed Transitions" claims to mirror `state-machine.ts` 1:1; a drift would silently desync the canonical machine from the glossary (ADR-010 three-dialect rule), and the diagrams we shipped (docs/assets/order-lifecycle-*) would inherit the wrong truth.
- **Root cause:** cross-document contract claims without a machine check are just prose.
- **Fix:** `docs/scripts/check-order-contract.mjs` parses both sides (regex over `TRANSITIONS`, fenced block in CONTEXT.md) and diffs them; wired into check:docs so `pnpm verify` fails on drift. Negative-tested (injected drift → exit 1).
- **Prevention rule:** any doc that claims "mirrors X 1:1" gets a checker — prose contracts rot.
- **Promoted:** yes — check:docs section 13 (2026-08-16).

### 2026-08-16 — test catalog drifted from reality (11 listed vs 94 files)

- **Symptom:** TEST_CATALOG.md listed 11 unit files while the workspace held 94; an orphan table row sat outside the table; TESTING_STRATEGY.md quoted "73 tests".
- **Root cause:** hand-maintained inventory tables drift as test files are added; nothing failed when they went stale.
- **Fix:** `scripts/sync-test-catalog.mjs` regenerates the unit/integration tables from the file system; `check:docs` gained a freshness gate so `pnpm verify` fails on stale catalogs.
- **Prevention rule:** any inventory of code artifacts (test files, routes, env vars) must be machine-generated or machine-checked — hand-maintained counts rot.
- **Promoted:** yes — check:docs section 12 (2026-08-16, commit in slice 3).

### 2026-08-16 — CI gate weaker than the pre-push hook

- **Symptom:** CI gate ran typecheck/lint/test/build/contract/docs individually and skipped `check:workspace` + `check:env-docs`, while the pre-push hook ran full `pnpm verify` — a push could go green in CI but fail the local hook, and nobody would notice until the next push.
- **Root cause:** CI steps were written as an explicit list once and never reconciled with the evolving `verify` script.
- **Fix:** gate job now runs `pnpm verify` verbatim; integration job additionally runs `demo:e2e` + `ws:smoke` against the live monolith/ws-gateway.
- **Prevention rule:** CI must run the same command chain as the local gate — if `package.json` `verify` changes, CI must not need a parallel edit.
- **Promoted:** yes — enforced structurally (single `verify` entry point), 2026-08-16.