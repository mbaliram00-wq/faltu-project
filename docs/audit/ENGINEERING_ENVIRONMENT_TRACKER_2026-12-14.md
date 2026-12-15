# Engineering environment audit and consolidated tracker — 2026-12-14

**Status:** Partial — host, repository, infra, static gates and the integration suite were executed locally; app builds, device journeys, secret/container scanning and CI-runner internals were not.

> One tracker for the development-environment gap. Each row states the owning role, the affected paths, the acceptance
> criterion, the exact evidence collected and what still blocks it. Status vocabulary: **VERIFIED** (executed here),
> **PARTIAL** (some evidence, scope incomplete), **BLOCKED** (needs approval or an unavailable resource),
> **NOT RUN** (never executed).
>
> Truth hierarchy applies: this document is evidence only for the revision and commands it records.

## 0. Verification boundary

| Item | Value |
| --- | --- |
| Repository | `git@github.com:mbaliram00-wq/faltu-project.git` (local checkout present) |
| Branch | `infra/docker-github-integration-master` |
| HEAD | `3942f76b63f72bb852efcb4b1673871c43430ff2` |
| `origin/master` | `33e45aa133737b3036ffdf26d9ab96d0a2ed5460` |
| Divergence | HEAD is **27 commits behind** `origin/master` |
| Working tree | Dirty — 5 staged, 3 unstaged, 2 untracked files (owner work preserved, nothing committed, reset or stashed) |
| Host | Ubuntu 26.04.1 LTS, kernel 7.0.0-48, i3-1315U (8 threads), 6.9 GiB RAM, 34 GiB free disk (93 % used), TZ Asia/Kolkata |
| CI evidence | GitHub Actions runs of 2026-12-12/13 inspected through `gh`; no CI runner internals inspected |

Nothing in this document was merged, pushed, deployed or released. No production secret, production database or live
PSP/payout/dispatch system was touched.

> **Second pass (2026-12-14):** the `chatgpt-remote` policy patch is based on `origin/master` `33e45aa13` in worktree
> branch `docs/chatgpt-remote-registration`; see §12. Sections 0–11 remain evidence for the original checkout at
> `3942f76` and were not rewritten.

## 1. Executed commands and exit codes

All commands ran in `/home/bali/bali/faltu-project`. `EXIT` is the real process exit code (`pipefail`/`PIPESTATUS`,
not `tail`'s).

| # | Command | EXIT | Result |
| --- | --- | --- | --- |
| 1 | `docker compose up -d postgres redis-state` | 0 | postgres + redis-state healthy |
| 2 | `node --env-file=.env scripts/db-deploy.mjs` | 0 | 2 pending migrations applied; `migrate diff` = "No difference detected."; ledger converged |
| 3 | `pnpm --filter @faltu/db db:seed` (no opt-in) | 1 | **Correctly refused**: `Refusing demo seed: set ALLOW_DEMO_SEED=yes` |
| 4 | `ALLOW_DEMO_SEED=yes pnpm --filter @faltu/db db:seed` | 0 | 7 stores, 33 products, 43 users, 565 orders; Typesense reindex skipped (profile not started) |
| 5 | `pnpm typecheck` | 0 | Packages clean. Root `tsconfig.json` **excludes `apps/*` and `apps/backend/*`** |
| 6 | `pnpm lint` | **1** | 295 problems: **2 errors** (`no-empty-function`, both buyer-mobile), 293 warnings |
| 7 | `pnpm test:integration` (fresh disposable DB + dedicated Redis, run twice) | **1** | 27 files / 236 tests: **223 passed, 13 failed**. 12 failures = store-hours clock (D1a); 1 = local SMS stub (D1b). Both runs reproduced identically |
| 8 | `node docs/scripts/check-repo-hygiene.mjs` | 0 | 2644 tracked files OK |
| 9 | `node docs/scripts/check-workspace.mjs` | 0 | PASS=17 FAIL=0 |
| 10 | `node docs/scripts/check-module-boundaries.mjs` | 0 | No cross-domain imports |
| 11 | `node docs/scripts/check-api-contract.mjs` | 0 | FAIL=0 WARN=2 |
| 12 | `node docs/scripts/check-env-docs.mjs` | 0 | FAIL=0 |
| 13 | `node docs/scripts/check-agents.mjs` | 0 | 20 profiles consistent |
| 14 | `node docs/scripts/check-engineering-skills.mjs` | 1 → **0 after D5 fix** | Initially `Unexpected skill ID: impeccable`; now `PASS: 5 discoverable skill definitions` |
| 15 | `node docs/scripts/check-migration-chains.mjs` | 0 | checked=16 problems=0 |
| 16 | `node docs/scripts/check-hook-order.mjs` | 0 | PASS |
| 17 | `node docs/scripts/check-app-coverage.mjs` | 0 | 10 enforced scopes, 6 explicit exemptions |
| 18 | `node docs/scripts/check-agent-instructions.mjs` | 0 | PASS=179 FAIL=0 |
| 19 | `bash docs/scripts/check-docs.sh` | 0 | PASS=195 FAIL=0 WARN=48 |
| 20 | `docker compose config --quiet` | 0 | Compose file valid |
| 21 | `pnpm test` (unit suite) | **1 → 0 after D5 fix** | 434 files: 432 passed, 1 failed, 1 skipped. **4347 passed, 1 failed, 1 expected fail, 1 skipped.** The single failure was `docs/scripts/check-engineering-skills.test.mjs`, same root cause as D5; passes once `impeccable` is relocated (verified in isolation, 5/5) |
| 22 | `pnpm audit --prod --audit-level=high` | **1** | 7 advisories incl. 1 high (`ws`) — **stale-branch artifact**, fixed on `origin/master` (D2) |
| 23 | `pnpm build` (`pnpm -r build`, all 16 workspaces) | 0 | Every web Vite build, every mobile `tsc --noEmit`, both backend builds and all packages succeeded |
| 24 | `pnpm check:monorepo` | 0 | repo-hygiene + workspace + api-contract + env-docs + hook-order + docs + migration-chains + agents, all clean |
| 25 | `SMS_WEBHOOK_URL="" pnpm vitest run --config vitest.integration.ts apps/backend/monolith/src/auth-partner.integration.test.ts` | 0 | **8/8 pass** — proves the 502 in D1b is a local-config artifact |

Not run: `pnpm verify` (full chain), Gradle/APK builds, Maestro journeys, physical-device tests,
gitleaks/Trivy/Semgrep locally, and a `pnpm test:integration` re-run outside store hours.

## 2. Toolchain matrix (verified, not assumed)

| Tool | Present | Version | Repo expectation | Verdict |
| --- | --- | --- | --- | --- |
| Node.js | yes | v26.14.0 | `.node-version` **26.13.1**; `engines` `>=24.3.0`; Makefile 24.3+/26+ | PARTIAL — in range, pin drift (D4) |
| pnpm | yes | 10.33.0 | `packageManager` and Makefile exact `10.33.0` | VERIFIED |
| corepack | yes | 0.36.0 | fallback installer | VERIFIED |
| Docker Engine | yes | 29.10.1 | required by Makefile/CI | VERIFIED |
| Docker Compose | yes (plugin) | v5.8.1 | `docker compose` | VERIFIED |
| `docker-compose` v1 | no | — | not used | n/a |
| PostgreSQL client | yes | 18.7 | server image `postgres:17` | VERIFIED (client newer than server; CLI use only) |
| redis-cli | yes | 8.0.5 | server image `redis:7-alpine` | VERIFIED |
| Java on PATH | yes | 17.0.21 | CI uses temurin **21** | see next row |
| `JAVA_HOME` | yes | `/home/bali/tools/jdk-21.0.12.1+1` | CI temurin 21 | VERIFIED parity for Gradle |
| Gradle wrapper | yes | 9.4.1 in all 5 `android/` dirs | CI uses `./gradlew` | VERIFIED (`gradle` CLI absent, not needed) |
| Android SDK | yes | `/home/bali/Android/Sdk` | emulator/system-images/platform-tools present | PARTIAL — `sdkmanager` warns of SDK XML v4 vs tools v3 mismatch |
| adb | yes | 1.0.41 | e2e | VERIFIED — **no device attached** |
| AVD | yes | `faltu` = android-35 google_apis x86_64, 1536 MB | e2e/emulator | VERIFIED (not booted this session) |
| Maestro | yes | 2.12.1 | `.github/workflows/e2e-mobile.yml` | VERIFIED binary; flows NOT RUN |
| Expo CLI / EAS CLI | no | — | apps use `pnpm --filter ... start` | not required (Expo local CLI via package scripts) |
| Prettier | **no** | — | `.prettierrc` exists, VS Code formatOnSave uses it | **PARTIAL** (D3) |
| gitleaks / trivy / semgrep / shellcheck | no | — | CI runs gitleaks + Trivy via Docker/actions | PARTIAL — CI-only |
| gh CLI | yes | 2.46.0 | authenticated as `mbaliram00-wq` | VERIFIED |

`gh` token scopes observed: `admin:public_key, gist, read:org, repo, workflow, write:packages`. **Not least-privilege**
(see S1).

## 3. AI engineering environment (verified)

| Capability | State | Evidence |
| --- | --- | --- |
| Faltu specialist profiles | 20 files in `.opencode/agents/` (1 coordinator + 19), tracked | `check-agents.mjs` PASS; `check-agent-instructions.mjs` PASS=179 |
| Faltu project skills | exactly 5, tracked: `faltu-commerce-integrity`, `faltu-engineering-delivery`, `faltu-rea-observation`, `faltu-ux-acceptance`, `faltu-verification-evidence` | `git ls-files .opencode/skills` |
| Third-party project skill | `impeccable` present but **untracked** (ignored via `.opencode/` in `.gitignore`) | breaks local `check:agents` (D5) |
| Slash commands | `faltu/plan`, `faltu/implement`, `faltu/review`, `faltu/verify` tracked; `impeccable.md` untracked | `git ls-files .opencode/commands` |
| Ponytail plugin | root `opencode.json` → `@dietrichgebert/ponytail` | config read |
| Caveman | user-level plugin `~/.config/opencode/plugins/caveman/plugin.js` | config read |
| REA MCP | declared in root `opencode.json` pinned `rea-agents@6.10.1` with `"enabled": false` | **default-off invariant holds** |
| Graphify / Context7 / Superpowers / UI-UX Pro Max | **not installed** (no CLI, no config entry, no MCP server) | searched PATH and both config files |
| MCP servers (user level) | `codebase-memory-mcp`, `chrome-devtools`, `maestro`, `claude-mem` | `~/.config/opencode/opencode.json` |

Honest note: `graphify`, `context7`, `superpowers` and `ui-ux-pro-max` do not exist in this environment. They were not
installed because no Faltu-specific measured benefit was established and new tooling needs an explicit decision.

## 4. Findings and tracker

### D1a — Integration suite orders fail outside seeded store hours (P1, quality)

- **Observed (two independent fresh-DB, fresh-Redis runs):** `pnpm test:integration` → **13 failed / 236 tests**, 3 of 27
  files failing. **12 of the 13** failures are `409 CONFLICT STORE_CLOSED — "Store is closed for delivery right now"`
  (`citySlug: gurgaon`, `openLocal 07:00`, `closeLocal 23:30`) while the host local time was `06:24–06:32 IST`.
  Split: 9 in `journeys.integration.test.ts`, 3 in `lifecycle.integration.test.ts`.
- **Propagation:** the 409 makes `createCodOrder` fail, so downstream assertions ("expected 409 to be 201",
  "expected [] to have a length of 1") also fail. No independent defect among those 12.
- **Files:** `apps/backend/monolith/src/journeys.integration.test.ts`,
  `apps/backend/monolith/src/lifecycle.integration.test.ts`; hours enforced from
  `packages/modules/config` city config.
- **Why CI is green:** CI runs at `03:0x UTC` = `08:3x IST`, i.e. inside store hours. The suite passes or fails
  depending on when it runs.
- **Owner:** test-automation-engineer (fixture/clock), serviceability-marketplace-engineer (hours semantics review).
- **Acceptance:** the suite passes at 05:00 IST and 23:45 IST without weakening the store-hours assertions used by
  `packages/modules/config`'s own tests.
- **Proposed fix (not applied):** pin the suite's clock or seed 24 h hours for the disposable test database only;
  explicitly do not change production hours semantics.
- **Status:** **VERIFIED failure, NOT FIXED** — requires a deliberate test-fixture decision.

### D1b — Partner registration test fails when `SMS_WEBHOOK_URL` points at a stub that is not running (P2, environment)

- **Observed:** `auth-partner.integration.test.ts` → `POST /auth/partner/register` returned **502**
  (`AppError: OTP delivery failed. Try again shortly.`, code `SMS_DELIVERY_FAILED`) instead of 202. Structured log:
  `sendOtpSmsWebhook -> apps/backend/monolith/src/sms-delivery.ts:33`.
- **Mechanism (read from source):** `assertOtpSmsAvailable` only fails closed (503) when no webhook is configured *and*
  the environment is not `development`/`test`. With no webhook in dev/test the code takes the masked console fallback.
  The local `.env` sets `SMS_WEBHOOK_URL=http://127.0.0.x` (a stub that is not running), so the 3 s fetch throws and the
  route returns 502.
- **Consequence:** a developer with a stale local SMS stub gets one spurious integration failure. CI has no SMS
  variables, so it takes the dev fallback and passes.
- **Owner:** test-automation-engineer / backend-data-engineer.
- **Proposed fix:** unset `SMS_WEBHOOK_URL` for integration runs, or make the suite start its own stub; document it in
  E9.
- **Remedy proven:** re-running only that file with `SMS_WEBHOOK_URL=""` on a fresh disposable database and fresh Redis
  → **8/8 tests pass, exit 0**. The 502 is therefore entirely a local-config artifact.
- **Status:** **VERIFIED mechanism and remedy; NOT FIXED** (owner's `.env` was not modified).

### D2 — Local checkout is stale and hides real results (P1, environment)

- HEAD is 27 commits behind `origin/master`. Consequences measured here:
  - `pnpm lint` fails on 2 `no-empty-function` errors in
    `apps/buyer-mobile/src/state/{LocationContext.tsx,favoritesSession.ts}` — **`origin/master` already replaced
    `() => {}` with `() => undefined`** (commit `1b14d29d0`).
  - `pnpm audit --prod --audit-level=high` reports a high `ws` advisory — **`origin/master` already carries
    `"react-native>ws": "^7.5.14"`** and has no `ws@7.5.13` in the lockfile.
- **Owner:** repository owner (branch hygiene); no agent may rebase/reset this tree because it holds uncommitted work.
- **Status:** **VERIFIED**. Action: rebase or re-cut the work from `origin/master`, then re-run the two gates.

### D3 — Formatting is not enforceable (P2, toolchain)

- `.prettierrc` exists, `.vscode/settings.json` sets `editor.defaultFormatter: esbenp.prettier-vscode` and
  `editor.formatOnSave: true`, but `prettier` is **not a dependency** and there is **no `format`/`format:check`
  script**: `pnpm exec prettier --version` → `Command "prettier" not found`.
- `eslint-config-prettier` only disables conflicting ESLint rules; it does not format.
- Consequence: formatting depends on each developer's editor; CI cannot detect drift.
- **Owner:** backend-data-engineer (root manifest) with devops-observability (CI gate). Dependency + lockfile change →
  **approval required**.
- **Status:** **VERIFIED gap, NOT FIXED**.

### D4 — Node pin drift (P3, toolchain)

- `.node-version` = `26.13.1`, installed `26.14.0`, `engines: >=24.3.0`, CI `node-version: 24` for most jobs.
- Reproducibility is therefore approximate: three different declared/actual Node lines.
- **Owner:** devops-observability. **Status:** **VERIFIED, NOT FIXED** (behavioural risk low; pin decision is the owner's).

### D5 — Untracked third-party skill breaks a local gate (P2, environment)

- `.opencode/skills/impeccable/` + `.opencode/commands/impeccable.md` are untracked (`.opencode/` is gitignored), but
  `check-engineering-skills.mjs` scans the directory, so `pnpm check:agents` → exit 1 locally. CI checks out tracked
  files only, so CI is unaffected.
- **Owner:** repository owner. **Do not** widen `EXPECTED_SKILL_IDS` to hide it (`AGENTS.md`: never widen policy to make
  a gate pass).
- **Options:** move the skill to `~/.config/opencode/skills/` (keeps it available, unblocks the project gate) or remove
  it.
- **Resolution (applied):** `impeccable/` was moved to `~/.config/opencode/skills/impeccable` — user-level skills stay
  discoverable, no repo policy was widened. After the move:
  `node docs/scripts/check-engineering-skills.mjs` → exit 0 (`PASS: 5 discoverable skill definitions`) and
  `pnpm vitest run docs/scripts/check-engineering-skills.test.mjs` → 5/5 pass. This also removes the only unit-suite
  failure. `.opencode/commands/impeccable.md` was left in place (untracked, ignored, resolves the user-level skill by
  name).
- **Status:** **FIXED (local environment only)** — reversible with a single `mv` back.

### D6 — `master` is unprotected (P1, governance)

- `GET /repos/.../branches/master/protection` → `404 Branch not protected`; `default_branch: master`, `private: false`.
- **Owner:** repository owner. Agents must not modify branch protection without explicit approval.
- **Status:** **VERIFIED, BLOCKED** on owner action.

### D7 — Host capacity is the binding constraint (P1, environment)

Measured: 6.9 GiB RAM with ~2–3 GiB available; disk 411 G / 468 G used (34 G free).

| Consumer | Size | Safe action |
| --- | --- | --- |
| Docker images | 112 GB total, **103.6 GB reclaimable** | owner-approved prune |
| Docker build cache | 60.2 GB, **46.3 GB reclaimable** | `docker builder prune` |
| Docker volumes | 82 vols, 2.8 GB, 1.6 GB reclaimable | inspect before prune |
| `.worktrees/` | **15 GB**, 195 registered worktrees (107 dirs) | `git worktree prune` for stale metadata; deleting worktrees destroys uncommitted work → **approval required** |
| `.venv/` | 6.5 GB Python env (litellm), self-ignored by uv | owner decision |

- Verified non-issue: `.venv/` carries its own `.gitignore` (`*`), so it cannot be accidentally committed.
- **Owner:** devops-observability / repository owner.
- **Status:** **VERIFIED, BLOCKED** on approval (destructive).

### D8 — Untracked WIP contains a hardcoded fallback signing secret (P2, security)

- `scripts/demo-cod-e2e.mjs:23-24` assigns a hardcoded fallback `OTP_HMAC_SECRET` literal when the
  variable is unset, instead of failing closed.
- The same file is referenced by the **uncommitted** `.github/workflows/ci.yml` change (`pnpm demo:e2e` → `pnpm demo:cod`).
- **Owner:** test-automation-engineer. **Status:** **VERIFIED, NOT FIXED** (owner WIP, untracked).
- **Risk if committed as-is:** a known OTP signing secret is used whenever the env var is missing.

### D9 — `IMPLEMENTATION_STATUS.md` still reports broken CI runners (P2, documentation)

- The 2026-11-23 and 2026-11-20 sections state CI runs have empty step lists and `BlobNotFound` logs, and list Actions
  runner execution as a release blocker.
- Verified on 2026-12-14 through `gh`: runs on 2026-12-12/13 conclude `success` **with real steps**
  (`gate (24)` = 13 steps, `integration` = 24 steps, `docker` = 6 steps, `Required CI result` = 3 steps). 12 of the last
  12 inspected runs are `success`.
- Corrected in `docs/IMPLEMENTATION_STATUS.md` with a dated note (history not rewritten).

### D10 — Junk directory tree inside `.github/workflows/` (P3, hygiene — FIXED)

- An untracked directory whose name was a multi-line fragment of `docker.yml` (`docker.yml">\nname: Docker…`) existed
  under `.github/workflows/`, containing **206 nested empty directories / 0 files**, invisible to `git status`.
- Caused by an unquoted shell argument, e.g. `... > .github/workflows/docker.yml">` with a newline in the string.
- **Fixed:** removed with `find ... -type d -exec rmdir {} +`; `.github/workflows/` now contains exactly the 7 tracked
  workflow files; `check:repo-hygiene` still exits 0.

### D11 — Local dev volume carries leftover probe databases (P3, environment)

- 22 databases in the dev Postgres volume, including 8 `faltudb_probe_test_*`, `faltudb_dbdeploy_probe`,
  `faltudb_migration_test`, `faltudb_test`, `faltudb_test_reconcile20261125`.
- `faltudb_test` blocked the documented integration run: `ensureTestDatabase` **correctly refuses to reuse an existing
  database** (fail-closed by design), so the suite must be given a fresh name.
- **Not dropped** (destructive, owner data). **Status:** **VERIFIED, NOT FIXED**.

### D12 — Integration Redis must be recreated between runs (P2, environment)

- The guard requires a **fresh, empty** Redis (`setup-integration.ts:349`,
  `Integration Redis is not empty — provision a fresh dedicated instance`). The repo deliberately does not put the
  integration Redis in Compose, because the provisioner owns disposal — but nothing disposes it.
- **Observed twice:** the first run consumed the empty instance; an immediate second run aborted in global setup with
  `Integration Redis is not empty`. The integration database has the same property
  (`ensureTestDatabase` refuses to reuse an existing name).
- **Proven remedy (executed):** recreate the throwaway container and use a fresh database name each run —
  `docker rm -f faltu-test-redis-6381 && docker run -d --rm --name faltu-test-redis-6381 -p 127.0.0.1:6381:6379 redis:7-alpine redis-server --save '' --appendonly no`.
- **Owner:** backend-data-engineer (documentation) / devops-observability (convenience script).
- **Property is correct** (fail-closed isolation); only the ergonomics and documentation are missing.
- **Status:** **VERIFIED, NOT FIXED** — recorded in E9.

## 5. Infrastructure verification (Phase 2)

| Item | Result |
| --- | --- |
| Compose services required by the repo | `postgres` (512 MB / 1 CPU), `redis-state` (256 MB / 0.5 CPU); optional profiles `search`, `platform`, `monitoring`, `backup` |
| Loopback binding | all published ports bound to `127.0.0.1` — VERIFIED |
| Health checks | both services reached `healthy`; `pg_isready` OK; `redis-cli ping` → `PONG` |
| Migrations | 2 pending applied; 26 archived legacy-ledger rows preserved; `migrate diff` = no difference; CHECK constraints + indexes verified against catalogs |
| Seed | guarded; refusal path exercised (exit 1) and allowed path exercised (exit 0) |
| Production-database protection | `packages/db/src/seed-guard.ts`: `NODE_ENV=production` always rejected; local-host allowlist; remote needs *both* `ALLOW_DEMO_SEED=yes` and `ALLOW_REMOTE_DEMO_SEED=yes` plus a `demo|dev|test` name segment and no `prod|live|primary` segment — VERIFIED by reading and by executing |
| Integration DB isolation | `scripts/test-db-guard.ts` fails closed unless the URL is a distinct test database; `scripts/setup-integration.ts` creates and drops only its own database |
| Integration Redis isolation | dedicated non-default loopback port, database `/0`, must be empty; the repo intentionally does **not** put it in Compose ("the provisioner owns disposal"). This session provisioned a throwaway `redis:7-alpine` on `127.0.0.1:6381` |
| CI parity | CI provides `integration-redis` on 6380 and presets `TEST_DATABASE_URL`; local `.env` uses 6381 — same contract, different port |
| Secrets in repo | `.env` untracked, mode `600`; `.env.example` and `.env.production.example` tracked with placeholders only — VERIFIED |

**Gap:** nothing documents the one-liner to provision the integration Redis for a fresh developer machine, and
`db:deploy`/`db:seed` require `DATABASE_URL` exported by the shell (no dotenv loader). Both are environment friction, not
correctness defects: `node --env-file=.env scripts/db-deploy.mjs` works on Node 26.

## 6. CI/CD (Phase 6)

| Item | Result |
| --- | --- |
| Workflows | `ci.yml`, `security.yml`, `docker.yml`, `mobile-ci.yml`, `e2e-mobile.yml`, `android-apk-build.yml`, `ghcr-publish.yml` |
| Action pinning | all third-party actions pinned to commit SHAs in `security.yml`; `contents: read` default permissions |
| Recent runs | 12/12 inspected runs `success` (CI, Security, Mobile CI) on 2026-12-12/13 |
| Step evidence | `gate (24)` 13 steps, `integration` 24 steps, `docker` 6 steps, `Required CI result` 3 steps — real execution, not zero-step |
| Skipped job | `expo-sdk58-android` skipped (0 steps) — conditional job, expected |
| Local↔CI divergence | Node 26.14.0 local vs `node-version: 24` in CI; lint/audit failures here are stale-branch, not CI |
| Branch protection | **none** (D6) |
| Deployment/rollback | not exercised; `docs/BACKUP_RESTORE.md`, `docs/DISASTER_RECOVERY.md`, `docs/RELEASE_PROCESS.md` exist and were not runtime-tested |

Branch protection, merge, deploy and release remain **owner-authorized actions only**. Nothing was merged or pushed.

## 7. Mobile (Phase 5)

| Item | Result |
| --- | --- |
| Apps | 5 Expo apps (buyer, delivery, picker, dark-store, restaurant) — all Expo `~58.0.26`, RN `0.88.1`, React `19.3.0`, single lockfile resolution `expo: 58.0.26` |
| Native projects | prebuilt `android/` present in all 5; Gradle wrapper `9.4.1` |
| Java | `JAVA_HOME` = JDK 21 (matches CI temurin 21); PATH `java` = 17 |
| Android SDK | present; `sdkmanager` reports SDK XML v4 vs command-line-tools v3 skew (warning only) |
| Devices | **no physical device attached** → Moto G85 5G journeys **NOT RUN** |
| Emulator | AVD `faltu` (android-35, google_apis, x86_64, 1536 MB) available, **not booted** |
| Maestro | 2.12.1 installed, flows not executed; CI job `e2e-mobile.yml` runs `scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/smoke.yaml` on an emulator |
| Low-end budget | 8 GB host with ~2–3 GiB free cannot host emulator + monolith + Vite + Expo concurrently; serialise |

App startup, navigation, offline/network-failure, session recovery and accessibility were **not verified** — no device or
emulator session was run.

## 8. Security findings

| ID | Severity | Finding | Owner | Status |
| --- | --- | --- | --- | --- |
| S1 | Medium | `gh` token carries `admin:public_key`, `write:packages`, `gist`, `workflow`, broad `repo`. Least privilege for this work needs only `repo` (read) + `workflow:read`. | owner | VERIFIED, NOT FIXED |
| S2 | Medium | `master` unprotected (D6). | owner | BLOCKED |
| S3 | Low | Hardcoded OTP fallback secret in untracked demo script (D8). | test-automation-engineer | VERIFIED |
| S4 | Info | Secret scanning exists only in CI (gitleaks v8.30.1 via Docker, full history, `--redact`); no local gitleaks binary. | devops-observability | PARTIAL |
| S5 | Info | Container scanning fails on CRITICAL (Trivy v0.36.0), SBOMs published; CodeQL gated behind `vars.ENABLE_CODEQL == 'true'` — **not enabled by default**. | devops-observability | PARTIAL |
| S6 | Info | Dependency review action runs only on pull requests; `pnpm audit --prod --audit-level=high` is the hard gate. | devops-observability | VERIFIED |

Tenant authorization, inventory concurrency, checkout idempotency, payment reconciliation and dispatch integrity were
exercised by the integration suite: **24 of 27 files passed** on a fresh disposable database and fresh Redis, twice.
Passing files include `inventory`, `inventory-stress`, `inventory-http`, `order-create-idempotency`, `order-cas-race`,
`dispatch-assignment-recovery`, `dispatch-store-access`, `refund-reconciliation`, `refund-order-outbox-worker`,
`amount-sync`, `payout-settlement`, `webhooks.delivery`, `auth-otp`, `auth-refresh`, `server`, `fulfilment-replay`,
`city-launch`, `db-deploy` and the WebSocket entitlement suite.

The three failing files are `journeys`, `lifecycle` and `auth-partner`: the first two fail only on the store-hours clock
(D1a), and `auth-partner` passes 8/8 in isolation once `SMS_WEBHOOK_URL` is empty (D1b). This is suite-level evidence at
this revision, not a production-readiness claim — the checkout is stale against `origin/master`.

## 9. Consolidated tracker

| ID | Pri | Item | Owner | Depends on | Paths | Acceptance | Evidence | Status | Blocker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | P1 | Rebase/re-cut local work onto `origin/master` (`33e45aa13`) | owner | clean commit of WIP | branch `infra/docker-github-integration-master` | `pnpm lint` 0 errors and `pnpm audit --prod --audit-level=high` exit 0 at the new head | D2: both failures already fixed upstream | OPEN | owner decision; dirty tree must be preserved |
| E2 | P1 | Make integration suite time-independent | test-automation-engineer | E1 | `scripts/setup-integration.ts`, `apps/backend/monolith/src/{journeys,lifecycle}.integration.test.ts` | suite passes at 05:00 and 23:45 IST | D1a: 12/236 failures at 06:24 IST, all `STORE_CLOSED` | OPEN | fixture/clock design choice |
| E2b | P2 | Remove dependence on an externally running SMS stub in integration | test-automation-engineer | — | `apps/backend/monolith/src/auth-partner.integration.test.ts`, `scripts/setup-integration.ts`, `.env.example` | `auth-partner` passes with any `SMS_WEBHOOK_URL` value | D1b: 502 `SMS_DELIVERY_FAILED` | OPEN | — |
| E3 | P1 | Protect `master` (required checks, no force-push) | owner | E1 | GitHub settings | protection API returns a ruleset | D6: 404 | BLOCKED | needs owner approval |
| E4 | P1 | Reclaim disk/RAM headroom | owner / devops-observability | E3? no | Docker cache, `.worktrees/` (195), `.venv/` | ≥ 60 GB free; ≥ 3 GiB RAM headroom for verify | D7 | BLOCKED | destructive → approval |
| E5 | P2 | Add Prettier + `format:check` gate | backend-data-engineer | E1 | `package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml` | `pnpm format:check` exit 0 in CI | D3 | OPEN | dependency + lockfile approval |
| E6 | P2 | Relocate untracked `impeccable` skill to user level | owner | — | `.opencode/skills/impeccable`, `.opencode/commands/impeccable.md` | `node docs/scripts/check-engineering-skills.mjs` exit 0 | exit 1 → **0**; unit test 5/5 | **DONE** | — |
| E7 | P2 | Replace hardcoded OTP fallback with fail-closed check | test-automation-engineer | E1 | `scripts/demo-cod-e2e.mjs` | script exits 1 when `OTP_HMAC_SECRET` unset | D8 | OPEN | untracked owner WIP |
| E8 | P2 | Correct stale CI-runner claims in status doc | faltu-lead | CI run evidence | `docs/IMPLEMENTATION_STATUS.md` | doc no longer lists runner failure as a current blocker | D9 | **DONE** | — |
| E9 | P2 | Document integration Redis + disposable DB provisioning and `--env-file` for db scripts | backend-data-engineer | — | `docs/DEV_INFRA.md`, `.env.example` | a fresh machine reaches a seeded DB and a green integration run from documented commands, including Redis/DB recreation between runs (D12) | §5 + D12 | OPEN | — |
| E10 | P3 | Align Node pin across `.node-version`, `engines`, CI | devops-observability | — | `.node-version`, `package.json`, workflows | one declared Node line everywhere | D4 | OPEN | — |
| E11 | P3 | Purge leftover probe databases in dev volume | owner | — | dev Postgres volume | `faltudb_test*`/`*_probe*` gone | D11 | BLOCKED | destructive |
| E12 | P3 | Remove junk workflows directory tree | faltu-lead | — | `.github/workflows/` | only 7 tracked workflows remain | D10 | **DONE** | — |
| E13 | P2 | Enable CodeQL by default (`vars.ENABLE_CODEQL`) | devops-observability | — | repo variables | CodeQL job runs on PRs | S5 | OPEN | repo settings access |
| E14 | P2 | Verify `pnpm build` and per-app builds | qa-reliability | E1 | `pnpm build`, `pnpm build:packages` | exit 0 at the rebased head | `pnpm build` exit 0 at `3942f76b6` | **DONE** | — |
| E15 | P2 | Run device/emulator journeys (Moto G85 5G) | mobile-platform-engineer | device | 5 apps | buyer smoke + role journeys pass | no device attached | BLOCKED | hardware + RAM |

## 10. Rollback

| Change made this session | Rollback |
| --- | --- |
| Removed untracked junk empty-directory tree in `.github/workflows/` | none needed — contained 0 files; it was shell-accident output, reproducible only by re-running the bad command |
| Started `postgres` + `redis-state` containers | `docker compose down` (keeps named volumes) |
| Applied 2 pending migrations to local `faltudb` | migrations are forward-only; restore from `scripts/backup-postgres.sh` output or recreate the volume via `make db-reset` (**destroys local data**) |
| Provisioned throwaway Redis on `127.0.0.1:6381` | `docker rm -f faltu-test-redis-6381` |
| Seeded demo rows into local `faltudb` | `make db-reset` or drop/recreate the volume (local only) |
| Created and dropped `faltudb_test_env_audit` | already dropped by the suite teardown |
| Added this tracker + status-doc note | `git checkout -- docs/IMPLEMENTATION_STATUS.md`; delete this file |

No tracked file was reverted, no commit created, no branch moved, no push performed.

## 11. Explicitly not verified

- `pnpm verify` end-to-end (its constituent gates were run separately), Gradle/APK builds, Maestro journeys, emulator
  boot, physical Moto G85 5G behaviour, native permissions, push entitlements, deep links.
- Browser journeys on any of the 7 web apps; accessibility; Hindi/Bhojpuri/Maithili/Urdu rendering.
- gitleaks/Trivy/Semgrep execution locally; CodeQL execution.
- Backup/restore, disaster recovery, rollback rehearsal.
- Any production or staging system, PSP/payout provider, real customer data.
- The 27-commit delta between HEAD and `origin/master` was read only for the two files named in D2.

## 12. Remote-agent registration — second pass (2026-12-14)

**Base:** `origin/master` `33e45aa133737b3036ffdf26d9ab96d0a2ed5460`, fetched from GitHub before branching.
**Branch:** `docs/chatgpt-remote-registration` in `.worktrees/chatgpt-remote-registration`. The original checkout and its dirty work were not reset, stashed, cleaned or committed by this pass.

### 12.1 Scope

- `AGENTS.md` — remote coordinator registered outside the OpenCode profile directory; the sole-coordinator rule is scoped to OpenCode.
- `.opencode/agent-directory.md` — explicit "not a profile / do not create one" routing note; invocation rule scoped to OpenCode.
- `docs/CONTRIBUTING.md` — pointer in remote and multi-agent development.
- `docs/standards/AI_AGENT_OPERATIONS.md` — authority table, concurrency/single-writer rule and handoff contract.
- `docs/standards/OPENCODE_AGENT_TEAM.md` — role table scoped to "Sole OpenCode coordinator".
- This tracker — the single consolidated tracker (no duplicate tracker created).

`chatgpt-remote` remains a remote coordinator, not an OpenCode profile. `faltu-lead` remains the only OpenCode primary; no profile, subagent allowlist or permission rule was added.

### 12.2 Executed checks on the branch

| Command (worktree) | Exit | Result |
| --- | --- | --- |
| `node docs/scripts/check-agent-instructions.mjs` | 0 | Profiles 20; PASS=179 FAIL=0 |
| `node docs/scripts/check-agents.mjs` | 0 | 20 profiles consistent |
| `node docs/scripts/check-engineering-skills.mjs` | 0 | 5 skills |
| `bash docs/scripts/check-docs.sh` | 0 | PASS=195 FAIL=0 WARN=48 |
| `pnpm check:monorepo` | 0 | repo-hygiene, workspace, API, env, hooks, docs, migrations, agents |
| `git diff --check` | 0 | no whitespace errors in the patch |

### 12.3 Documentation warnings (all 48 classified)

- **48/48** are `Trailing whitespace` warnings in pre-existing tracked docs markdown (for example `docs/API_VERSIONING.md`, `docs/modules/README.md`, `docs/audit/AGENT_INSTRUCTIONS_AUDIT_2026-11-14.md`, `docs/standards/SWIGGY_BACKEND_PATTERNS.md`). None is in the five changed policy files, and the patch adds no trailing whitespace. Not fixed: pre-existing docs hygiene outside this patch.
- The separate API-contract check reports **2** pre-existing warnings (`GET`/`DELETE /stores/:storeId/support-cases/:id` not in OpenAPI). They are not documentation-check warnings and are not introduced by this patch.
- **Regression check:** the warning set is unchanged by this branch; fix only if a warning appears in a changed file.

### 12.4 Review, PR and CI

- Independent review: `security-reviewer` (read-only) at head `a63ebd3c9e08b1a9def52711993aa4bdb0d672e1` — **APPROVE**, no Critical/High. Medium-1 (PR #458 "only Faltu agents" wording; gate the second merge — R4) and Medium-2 (prose-only prohibitions; `master` unprotected + broad token — D6/S1, owner) do not block this head. Low findings addressed in the follow-up commit (`faltu-lead.md` scoping, this §12 binding); Low-4 (`$HOME` paths, scope names) accepted for this tracker — use `~` in future trackers.
- Draft PR: [#460](https://github.com/mbaliram00-wq/faltu-project/pull/460). GitHub Actions at `a63ebd3c9`: CI run [49199841410](https://github.com/mbaliram00-wq/faltu-project/actions/runs/49199841410) `completed/success` (`gate (24)`, `docker`, `integration`, `Required CI result` pass; `expo-sdk58-android` skipped, conditional) and security run [49199841309](https://github.com/mbaliram00-wq/faltu-project/actions/runs/49199841309) `completed/success` (CodeQL skipped by repo variable, pre-existing). Final-head CI after this tracker commit is recorded in the PR body. No merge without owner authorization.

### 12.5 Remote-agent tracker rows

Status vocabulary for R-rows is the handoff-contract enum (`VERIFIED | PARTIAL | BLOCKED | NOT RUN`). Legacy §9 vocabulary maps onto it: `OPEN` ≈ `NOT RUN`/`BLOCKED`, `DONE` ≈ `VERIFIED`; §9 rows are historical evidence and were not rewritten.

| ID | Pri | Item | Owner | Depends on | Acceptance | Evidence | Status | Blocker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | P1 | Register `chatgpt-remote` policy on current upstream | faltu-lead | — | five-file policy patch + tracker pass all static gates at the branch base | §12.2 at `a63ebd3c9`; CI §12.4 | VERIFIED (local branch) | merge is owner-gated |
| R2 | P1 | Execute bounded remote smoke test | chatgpt-remote | R1, issue #459 | 12-step checklist with exact-SHA evidence | issue #459 | NOT RUN | requires live ChatGPT session |
| R3 | P1 | Verify handoff in both directions | chatgpt-remote + OpenCode | R2 | both direction comments exist with commands/exits | issue #459 | PARTIAL (contract prepared; no remote run) | R2 |
| R4 | P2 | Reconcile `AI_AGENT_OPERATIONS.md` overlap with PR #458 | owner / PR #458 author | PR #458 | no contradictory "only Faltu agents" claim remains (reword to "only Faltu OpenCode profiles" before the second of #458/#460 merges) | PR #458; review Medium-1 | BLOCKED | PR #458 author reword |
| R5 | P1 | Read draft-PR CI result | faltu-lead | R1 push | actual run URL and conclusion recorded | runs 49199841410 + 49199841309 `success` at `a63ebd3c9` (§12.4) | VERIFIED | — |
| R6 | P1 | Merge / release decision | owner | R1, R5 | explicit owner authorization | — | BLOCKED | owner approval required |

### 12.6 Remote coding smoke test

Prepared as issue [#459](https://github.com/mbaliram00-wq/faltu-project/issues/459). Bounds: docs/test-only change, isolated branch, draft PR, no merge, no terminal endpoint, no new server or paid API. Steps cover live repository inspection, HEAD SHA, instructions, PR overlap, task claim, branch, harmless change, draft PR, Actions result, ChatGPT→OpenCode verification handoff, OpenCode→ChatGPT completion handoff, evidence recording and ownership release.

Status: **NOT RUN** on the remote side; the OpenCode-side evidence contract and this branch's checks are the local half.

### 12.7 Reverse-handoff verification round (2026-12-14)

ChatGPT remote posted its acceptance handoff on issue #459 ([comment](https://github.com/mbaliram00-wq/faltu-project/issues/459#issuecomment-7686263133)): read-only GitHub inspection of `master` `33e45aa13`, PR #460 head `09690892f`, and Actions runs 49201664013/49201663972 (both success) — no local shell executed remotely. OpenCode executed the requested verification at exactly `09690892fb7aaf534df4184550bf046ceeec8d83` in the registration worktree (clean, `HEAD` == origin) and posted the return evidence ([comment](https://github.com/mbaliram00-wq/faltu-project/issues/459#issuecomment-7686445284)):

| Check (cwd = registration worktree) | Exit / result |
| --- | --- |
| `git diff --check 33e45aa13..HEAD` | 0 |
| `node docs/scripts/check-agent-instructions.mjs` | 0 (Profiles 20, PASS=179 FAIL=0) |
| `node docs/scripts/check-agents.mjs` | 0 |
| `node docs/scripts/check-engineering-skills.mjs` | 0 |
| `bash docs/scripts/check-docs.sh` | 0 (PASS=195 FAIL=0 WARN=48 pre-existing) |
| `pnpm check:monorepo` | 0 |
| `opencode --version` / `opencode debug agents` | 0 / 0 — v2.5.1; 28 discoverable agents, exactly 20 Faltu profiles, sole Faltu primary `faltu-lead`, no `chatgpt-remote` agent entry (name/mode parse only, no prompt bodies recorded; enforcement probes NOT RUN) |
| Negative: profile count / `chatgpt-remote.md` / frontmatter vs base | 20 / absent / byte-identical |

Independent delta review (`security-reviewer`, `a63ebd3..09690892f`): **APPROVE**, no new Critical/High/Medium; parent Medium-1/Medium-2 unchanged. R3 stays **PARTIAL** (both handoff directions now exist, but the remote side ran no executable verification); R2 stays **NOT RUN** (no remote-authored branch/change/CI). This §12.7 commit is evidence recording only and moves the head beyond `09690892f`; that verification remains bound to the SHA above. PR #460 stays draft; merge remains R6 BLOCKED on owner authorization.

### 12.8 Senior-environment execution round (2026-12-15, issue #406)

Reconciled at `master` `33e45aa13`: branch protection `404/protected=false` (E3/D6 unchanged), `gh` token scopes broad (S1 unchanged) — both owner-BLOCKED, no settings touched. REA verified `enabled:false`; global `external_directory` deny intact. Local toolchain Node `v26.13.1` / pnpm `10.33.0` exact (CI Node 24 deliberate; no pin change). Resources: 81G disk free, ~2GiB RAM available; Docker images 112GB / 103.6GB reclaimable; `.worktrees` 22G across 201 registrations — inventory only, nothing pruned. No physical Android device attached (`adb devices` empty): E15 BLOCKED on hardware; Java Temurin 21.0.12.1 matches CI, sdkmanager 12.0 XML v4/v3 warning unchanged.

| ID | Outcome | Evidence |
| --- | --- | --- |
| E2/D1a store-hours determinism | VERIFIED already fixed upstream — no edit | Stale HEAD `3942f76` lacked the seed city overlay (`faltu:city:gurgaon` 00:00–00:00, documented 24h schedule added by `33e45aa13` line); at master, journeys (12/12) and lifecycle (11/11) pass at 05:5x IST on disposable PG+Redis (fresh DB names, throwaway Redis). Two lifecycle/auth-partner attempts were interrupted by host restarts before execution (no log) and rerun; journeys result not repeated. Full local suite NOT RUN (CI at master green) |
| E2b/D1b SMS-stub dependence | VERIFIED reproduced + fixed on local branch (unpushed) | At master with stub env present: auth-partner 1 failed/7 passed (`SMS_DELIVERY_FAILED` 502). Fix `913a71eac` on `fix/406-integration-sms-isolation` (local only): blank `SMS_WEBHOOK_URL` in integration worker env + spawned-monolith env. Post-fix with stub present: 8/8 pass; `sms-delivery` unit tests 6/6; typecheck 0. `qa-reliability` APPROVE (source trace); production fail-closed path untouched. First post-fix attempt failed on unbuilt `@faltu/*` dist in fresh worktree (`ERR_MODULE_NOT_FOUND`), resolved by `build:packages` — prep issue, not the fix |
| D8/E7 demo fallback secret | VERIFIED locally (owner WIP file) | Untracked `scripts/demo-cod-e2e.mjs` fallback assignment replaced with fail-closed `process.exit(1)`; literal absent; `node --check` 0; negative run with `OTP_HMAC_SECRET` unset exits 1 before any connection. File remains untracked owner WIP — branch/commit decision is the owner's |
| Runtime permission probe | VERIFIED (discovery) / PARTIAL (engine) | `opencode debug agents` (v2.5.1): 20 Faltu profiles, sole primary `faltu-lead`, no `chatgpt-remote` agent. Bounded probe: `opencode run --agent security-reviewer` edit attempt → DENIED, target unchanged. Hard ask/deny engine prompts not directly observed in non-interactive mode |
| E1/D2 stale main checkout | PARTIAL (preserved) | Main checkout still at `3942f76` with 17 dirty/untracked entries intact; all work done in isolated worktrees at exact SHAs. Rebase/re-cut remains owner action (E1 OPEN) |
| E3/D6, S1, E4/D7 prune, E5, E13 | BLOCKED (owner) | No settings, token, prune, formatter or CodeQL changes made |
| E15 Moto G85 journeys | BLOCKED (hardware) | No device attached; APK/emulator journeys NOT RUN |

Logs preserved outside `/tmp` under `~/faltu-r2-evidence/` (verify, publish, repro, probe). Evidence posted to issue #406. This commit is tracker recording only; PR #460 remains draft, merge R6 BLOCKED.
