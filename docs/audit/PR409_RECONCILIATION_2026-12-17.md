# PR #409 reconciliation and verification report — 2026-12-17

**Status:** Partial — local repository, unit, guarded PostgreSQL/Redis integration, schema/migration execution, Android Metro bundle, native Android debug APK, physical-device buyer journey and repaired buyer Maestro smoke/auth flows completed; independent reviews remain partial, several device/release flows were not run, and GitHub CI, security clearance, approval-gated auth/session fixes, restaurant-mobile device journeys and release actions remain open.

**Owner:** `faltu-lead` (local coordinator).

**Worktree:** `/home/bali/bali/faltu-project/.worktrees/pr409-integrate`

**Branch / head:** `integrate/pr409-reconcile-20261217` — merge commit `2bf3344d4c353d66f40dff3803191569336aae0e`; first parent candidate snapshot `f3a1772e4753085618ccac8138f0cb4fa320b46d`; merged `origin/master` `e5fd66f78d645f44282c789cabe328930f7db1f7`; merge base `e6168545892e7a8725148e64a7ac84a0287f9a9b`. Local head before this report update: `91abdf982b1c0c04d9817f662c4510014cac5c3f` (docs-only commits on top of source tree `4214581c1`); the test-only `.maestro` repair and report/ledger updates are committed locally together after verification.

**Disposition:** Local commits only. Nothing pushed. PR #409 remains a draft. The main workdir `/home/bali/bali/faltu-project` was left untouched. No production secrets, production databases, real customer data, live PSP calls, payout transfers or production dispatch actions were accessed.

## 1. Goal and scope

Reconcile the PR #409 candidate changes (six fixes summarised in the PR #409 status report: P0 session/identity, Metro import, buyer identity, checkout recovery, support idempotency, P1 scheduled reopening) with the newer `origin/master` changes across the 16 conflicted paths, preserve both the candidate fixes and master's newer safeguards, and run local verification against the exact merged revision.

Non-goals and exclusions:

- No push, default-branch merge, force-push, release or deployment.
- No live PSP, payment, payout, customer-notification or production dispatch actions.
- No migration/schema edits; `packages/db/prisma/migrations-baseline/20261217051000_support_case_actor_keys/migration.sql` remains as supplied by the candidate and is approval-gated.
- No EAS build/store submission, production signing or release deployment. Buyer device journeys were later run locally on a physical Moto G85 (appendix 8); restaurant-mobile device journeys were not run.

## 2. Agents actually invoked

- Earlier in this session: `mobile-ux-engineer` and `backend-data-engineer` were delegated bounded conflict-resolution sub-tasks. Both reached max steps and returned **partial** handoffs; their summaries were not treated as verification and no follow-up turns were sent.
- Reconciliation/report pass: `faltu-lead` only (coordinator edits, command execution and reporting).
- Follow-up review and repair passes:
  - `qa-reliability`: independent static/unit review of the reconciled restaurant-mobile seam (`apps/restaurant-mobile/App.tsx`, `order-ops.ts`) found no merge-introduced defect; 281 restaurant-mobile tests and typecheck exit 0; behavioral gaps recorded for `settlementFlight`, handover expiry and support-retry unmount/race. Independent read-only review of the 23-file buyer `.maestro` repair returned **APPROVE** for a scoped test-only local commit only (not full-suite, merge, push or release approval); its findings are recorded in section 4.2. QA did not execute device tests.
  - `security-reviewer`: partial static review that hit max steps; returned two session/identity findings and no code edits. Lead reproduced finding 1 live (section 4.2) and mapped finding 2 to source; both remain approval-gated follow-ups.
  - `data-migration-reviewer`: partial static review that hit max steps; rated SQL/schema parity consistent, additive and fail-closed, with rollout hazards flagged. Lead filled execution gaps on a disposable PostgreSQL database (section 4.2); migrations remain approval-gated.
  - `test-automation-engineer`: bounded edits to 23 files under `apps/buyer-mobile/.maestro/**` only (no product, CI or config changes), delivered via iterative handoffs after each device failure; lead inspected every diff and ran the device flows.
  - `localization-accessibility-reviewer` and `devops-observability` were not invoked in this pass; formal sign-off remains pending.

## 3. Conflicted paths resolved

All 16 conflicted paths were reconciled and committed in `2bf3344d4`; one additional test fixture was repaired to make the merged type graph compile:

| Path | Resolution summary |
| --- | --- |
| `packages/modules/support/src/service.ts` | Kept master's authenticated viewer role/id check and fail-closed `deps.canAccessOrder(orderId, viewer)` before idempotent replay and reply/update writes; kept PR actor-key idempotency (`supportKey`) and trimmed `subject` / `message`. |
| `packages/modules/support/src/idempotency.test.ts` | Post-merge compile fix: added the now-required `viewer` to `CreateCaseInput` fixtures so support build/tests compile. |
| `packages/api-client/src/index.ts` | Union of master `setRiderAvailability` and PR generation-fenced `startRefresh`/`assertCurrent`/per-attempt CSRF re-read, 401 logout fencing, `SupportRetryStore`, `supportWrite` and `supportOperation`. |
| `apps/buyer-mobile/src/infrastructure/apiClient.ts` | Wired `getSessionGeneration`, `getSupportActor`, `supportRetryStore`; identity changes bump session generation. |
| `apps/buyer-mobile/src/infrastructure/retryingFetch.ts` | Kept PR replayable-mutation-only retry/abort handling (`isReplayableMutation`, `attempts = replayable ? maxRetries : 0`) plus master comment that unkeyed mutations are never resent. |
| `apps/buyer-mobile/src/state/SecureAuthProvider.tsx` | Union of master storage locks, pending-logout record checks and fail-closed pending-queue parsing with PR `/me` restore gate, refresh identity validation, `buyerId`/`setBuyerId`/`useBuyerId`, generation-epoch fencing, token+generation refresh dedupe and session-end cache clearing. |
| `apps/buyer-mobile/src/state/SecureAuthProvider.test.tsx` | Master tests plus PR refresh/session-lifecycle tests; API-client mock captures token getter and mocks session helpers. |
| `apps/restaurant-mobile/App.tsx` | Resolved 55 conflict hunks: retained PR localized owner-scoped hardening, menu-write / refresh-policy / rider-read modules, owner retirement helpers, generation-fenced board/menu/addon/write paths, report-read fencing and single-slot support retry confirmation; took master clock/expiry block (hunk 8); removed auto-merged duplicate declarations; ported master's non-blocking partner settlement refresh after confirmed board publish with a `settlementFlight` generation fence; removed duplicate `boardLoadedAt`, `resetSupportRetry` and per-key support retry alert remnants. |
| `apps/restaurant-mobile/src/i18n.ts` | Kept merged English/Hindi keys and removed the duplicate `support.sendUnconfirmed` / `support.reviewed` entries that broke TS1117. |
| `apps/restaurant-mobile/src/order-ops.ts` | Kept union of PR SLA/order ops and master handover/restaurant-flag behaviour. |
| `apps/restaurant-mobile/src/order-ops.test.ts` | Kept corresponding PR SLA/lane tests and master handover-flag tests. |
| `apps/restaurant-mobile/src/menu-recovery.test.ts` | Restored PR assertions for menu retirement/offline read recovery against final App wiring. |
| `apps/restaurant-mobile/src/partner-ux-presentation.test.ts` | Restored PR presentation/accessibility/clock/support assertions and added master report-scoping assertions (`runScopedReportReads`, `reportFlight` key/owner checks). |
| `docs/openapi.yml` | Merged master viewer/order-403 wording with PR idempotency-key replay/409 wording. |
| `packages/modules/eta/src/index.ts` | Kept merged comment/code equivalent to master/PR. |
| `scripts/setup-integration.ts` | Kept master direct `spawn(process.execPath, [tsxCli, 'src/server.ts'], { cwd: monolithDir })` setup. |
| `docs/TEST_CATALOG.md` | Regenerated with `node scripts/sync-test-catalog.mjs` after source conflicts were resolved. |

The merge commit itself touches 149 files versus the candidate snapshot parent (`git diff --name-only HEAD^1 HEAD | wc -l`), encompassing the merged master changes plus the reconciled paths.

## 4. Commands and verification evidence

All commands below were run from the worktree `/home/bali/bali/faltu-project/.worktrees/pr409-integrate` unless a component directory is shown. Exit codes are exact shell exit statuses; logs were captured under `/tmp/opencode/`.

| # | Command | Exit | Result |
| --- | --- | --- | --- |
| 1 | `pnpm install --frozen-lockfile` | 0 | Dependencies installed (Node v26.13.1, pnpm 10.33.0). |
| 2 | `pnpm build:packages` (first run, in `packages/modules/support` dependency graph) | non-zero | Failed on `packages/modules/support/src/idempotency.test.ts` TS2741: missing required `viewer` in `CreateCaseInput` fixtures. Fixed by adding `viewer`. |
| 3 | `cd packages/modules/support && pnpm exec tsc -b` | 0 | Support package compiled. |
| 4 | `cd packages/modules/support && pnpm exec vitest run` | 0 | 3 files, 56 tests passed (`idempotency.test.ts`, `support.test.ts`, `routes.order-filter.test.ts`). |
| 5 | `pnpm build:packages` (after fix) | 0 | All workspace packages and buyer/delivery apps built. |
| 6 | `pnpm --filter @faltu/restaurant-mobile build` (first run) | 2 | Failed TS1117 duplicate properties in `src/i18n.ts` lines 205-206 and 501-502. Removed the duplicate entries. |
| 7 | `pnpm --filter @faltu/restaurant-mobile build` (after fix) | 0 | `tsc -p tsconfig.json --noEmit` clean. |
| 8 | `pnpm --filter @faltu/restaurant-mobile test` | 0 | 23 files, 281 tests passed. |
| 9 | `pnpm --filter @faltu/buyer-mobile build` | 0 | `tsc -p tsconfig.json --noEmit` clean. |
| 10 | `pnpm typecheck` | 0 | Root TypeScript check clean. |
| 11 | `pnpm check:agents` | 0 | 20 profiles; agent policy and skill inventory checks passed. |
| 12 | `pnpm --filter @faltu/db exec prisma validate` | 0 | Prisma schema valid (root `pnpm exec prisma validate` was not valid because the CLI lives in `@faltu/db`). |
| 13 | `pnpm verify` | 0 | Full gate completed with `VERIFY_EXIT=0` (`/tmp/opencode/verify.log`, 4424 lines). Root unit/coverage: 450 passed, 1 skipped (451 files); 4,620 passed, 1 skipped (4,621 tests). Buyer-mobile `test:tsx`: 25 files / 295 tests passed. Lint, build, workspace (`PASS=195 FAIL=0 WARN=48`), env-docs, api-contract (`FAIL=0 WARN=2`), hook-order, migration-chains, docs and agents checks passed. |
| 14 | `TEST_DATABASE_URL='postgresql://faltu:testpass@127.0.0.1:15440/faltu_test_409i' TEST_REDIS_URL='redis://127.0.0.1:6393/0' INTEGRATION_PORT=3199 pnpm test:integration --maxWorkers 1 --retry 0` | 0 | 29 files, 257 tests passed (`/tmp/opencode/integration.log`, 343s). Guarded disposable DB `faltu_test_409i` created, schema pushed, seeded, then dropped by setup teardown. Logs include expected 403 `Linked order not accessible` responses from support linked-order authorization checks. |
| 15 | `cd apps/buyer-mobile && pnpm exec expo export --platform android --max-workers 1 --output-dir /tmp/opencode/pr409-expo-export` | 0 | Android Hermes bundle produced: `_expo/static/js/android/index-a4abb0e801cfdf22ac8ebf698384c92b.hbc` (5.8 MB) and 36 assets. Sentry config warning about missing organization/project env is a non-fatal warning. |
| 16 | `cd apps/buyer-mobile/android && ./gradlew --no-daemon --no-parallel --max-workers=1 -Dorg.gradle.jvmargs='-Xmx1536m -XX:MaxMetaspaceSize=384m' -Dkotlin.daemon.jvmargs='-Xmx1024m' -PreactNativeArchitectures=arm64-v8a :app:assembleDebug` (4 attempts total) | 0 (final) | `BUILD SUCCESSFUL in 2m 16s`; 461 actionable tasks (38 executed, 423 up-to-date). Debug APK emitted at `apps/buyer-mobile/android/app/build/outputs/apk/debug/app-debug.apk` (71,093,022 bytes, Android package). Earlier three attempts were interrupted by a 1,500 s timeout and server restarts before incremental completion; no compile error was logged. |
| 17 | `pnpm check:docs` (after adding this report and the lessons entry, and rerun after the follow-up evidence update) | 0 | All critical docs/link/status and agent-instruction checks passed (initial `/tmp/opencode/check-docs-after-report2.log`; final rerun `/tmp/opencode/check-docs-pr409-final.log`, `Profiles: 20 PASS=179 FAIL=0`). No broken links or missing status findings. |

Integration infrastructure was provisioned exclusively for this run: disposable Docker containers `postgres:18-alpine` on `127.0.0.1:15440` (database `postgres`, test database `faltu_test_409i` created by the guarded harness) and `redis:8-alpine` on `127.0.0.1:6393`. Both containers were removed with `docker rm -f` after the run. No working or remote database was used.

Known non-failing warnings observed:

- `pnpm verify`'s API contract check reports 2 warnings for source routes `GET /stores/:storeId/support-cases/:id` and `DELETE /stores/:storeId/support-cases/:id` not present in OpenAPI (in `packages/modules/catalog/src/routes.ts`); 0 failures. Follow-up documentation decision needed if these partner support-case routes are to be published.
- `git diff --cached --check` reported pre-existing whitespace findings in `docs/SETUP.md:3` (trailing whitespace) and `docs/audit/PR425_EXECUTION_TRACKER.md:945` (blank line at EOF) carried by the merge; not changed in this pass.

## 4.2 Follow-up verification: migration execution, security findings, reviews and Maestro repair

### Migration execution (approval-gated schema, no edits)

`data-migration-reviewer` (read-only; hit max steps and returned a **partial** static handoff) rated SQL/schema parity consistent, additive and fail-closed, and flagged medium rollout hazards: non-concurrent `CREATE UNIQUE INDEX` builds with `SET LOCAL lock_timeout = '5s'` and explicit `BEGIN/COMMIT` under Prisma migrate. The SQL file contains only the lock timeout, the duplicate-row precheck and the two non-concurrent unique indexes; the mixed-writer rollout caution was reviewer analysis, not text recorded in the migration.

Lead execution on a fresh disposable PostgreSQL database `faltu_mig_test_409` (dropped afterward):

| Command (worktree root unless shown) | Exit | Evidence |
| --- | --- | --- |
| `pnpm check:migration-chains` (`node docs/scripts/check-migration-chains.mjs`) | 0 | `checked=18 dirs  problems=0`; `/tmp/opencode/check-migration-chains.log`. |
| `pnpm --filter @faltu/db exec prisma migrate deploy` (fresh `faltu_mig_test_409`) | 0 | All 18 migrations applied, including `20261217051000_support_case_actor_keys`; `/tmp/opencode/prisma-migrate-deploy-test.log`. |
| Prisma `migrate diff` (migrations applied to disposable DB vs `packages/db/prisma/schema.prisma`) | 0 | `No difference detected.`; `/tmp/opencode/prisma-migrate-diff-test.log`. |

This proves the migration chain executes cleanly and matches the Prisma schema on an empty synthetic database. It does **not** prove lock-safe rollout on a populated production-scale `SupportCase` table; the migration remains approval-gated.

### Security findings (no code edits; approval-gated follow-ups)

1. **Logout/refresh race (pre-existing in both reconciled parent trees, not introduced by this merge).** Live sequential check on the local synthetic stack (`/tmp/opencode/auth-race-sequential-check.log`): refresh returns `200` with a successor credential; `POST /auth/logout` using the pre-refresh (retired) access token returns `401 Invalid or expired session`; subsequently the successor `GET /me` returns `200` and successor refresh returns `200`, while the old token's `/me` returns `401`. This is consistent with `expressAuth` in `packages/utils/src/auth.ts` rejecting a retired access token before the logout route in `apps/backend/monolith/src/server.ts` can resolve the session family and revoke it. Session-family revocation requires owner approval and `backend-data-engineer`/specialist coordination before any fix.
2. **Restore `/me` failure/slow-timeout credential handling (present in the candidate branch before merge; low/medium hygiene gap).** In `apps/buyer-mobile/src/state/SecureAuthProvider.tsx:111-123`, `verifyRestoredSession` maps non-2xx responses and fetch/network exceptions to `{ok:false}`; `finish` (`:356-376`) then clears stored access/refresh tokens without enqueueing a pending logout revocation, so a transient network/5xx failure discards local credentials while the server family may remain live up to its TTL. The 1500 ms timeout (`:391-392`) calls `finish(null, null)`, leaving stored tokens in SecureStore while the UI is signed out. `security-reviewer` returned this as a **partial** static handoff after hitting max steps; no code edit was made and this remains an approval-gated follow-up.

### Buyer Maestro test-only repair (local commit with this report)

`test-automation-engineer` changed 23 files, all under `apps/buyer-mobile/.maestro/**` (22 YAML flows + `README.md`); no product code, CI, package or configuration files changed. Changes:

- Replaced stale signed-out auth-gate text `"Sign in to Faltu"` with current `"Welcome to Faltu"` where flows wait on the auth screen, retaining `id: auth-dev-login`.
- Fixed the Orders-tab text collision in `home/shared/auth.yaml`, `search/setup.yaml` and `smoke.yaml` by waiting on testIDs `orders-count|auth-dev-login` and then `orders-count`.
- Replaced five `point: "88%,93%"` Profile-tab taps in four `settings/` flows with `id: tab-profile`; replaced stale `"Send OTP"` matches with `id: auth-send-otp`; used `id: home-signin` for the Home guest card in `home/home-deeplink.yaml`.
- Updated `smoke.yaml` with a conditional location heal (Profile → Addresses → `address-saved-home` → Home) because `LocationContext` is session-local and `launchApp` force-stops the app; updated its Food-mode wait from the zero-order-stale `"Order again from your history"` to current `"Restaurants delivering here|Restaurants on Faltu"` header text; documented the seeded Home-pin prerequisite in `.maestro/README.md`.

Validation: PyYAML `safe_load_all` on all changed YAML files exit 0; `git diff --check` exit 0; path-scope check found no changed file outside `apps/buyer-mobile/.maestro/`.

Lead device runs after repair (Moto G85 `ZA22347M3M`, local synthetic stack, `scripts/e2e-buyer.sh` from worktree root, `API_URL=http://localhost:3000 E2E_DEVICE=ZA22347M3M`):

| Flow(s) | Exit | Result / evidence |
| --- | --- | --- |
| `apps/buyer-mobile/.maestro/smoke.yaml` | 0 | Passed in 1m49s; artifacts `e2e-artifacts/20261217_152307`; log `/tmp/opencode/maestro-repaired-smoke5.log`. |
| `apps/buyer-mobile/.maestro/auth/login.yaml` | 0 | Passed in 33s; artifacts `e2e-artifacts/20261217_145919`; log `/tmp/opencode/maestro-repaired-login2.log`. |
| `auth/first-launch.yaml`, `auth/logout.yaml`, `auth/session-restore.yaml`, `home/home-deeplink.yaml` | 0 for each (wrapper aggregate exit 1 due to other flows in same batch) | Passed 24s, 39s, 46s and 1m16s respectively; artifacts `e2e-artifacts/20261217_151626`; log `/tmp/opencode/maestro-repaired-subset.log`. |
| `auth/invalid-auth.yaml` (in same batch) | 1 (flow) | Failed waiting for `id: auth-error` after local backend returned `200` `/auth/otp/send` and UI showed `"OTP sent to +919876543210"`; this is a local-dev behavior mismatch in the stale flow, not a repaired-selector failure. Artifacts `20261217_151626`. |
| `settings/logout.yaml` (after `tab-profile` fix), `settings/hub.yaml` | 1 (both flows) | `settings/logout` reached Settings (hierarchy showed `settings-logout` bounds `[41,1715][1039,1865]`) but `scrollUntilVisible` failed to find it; `settings/hub` failed on stale `"Wallet"` expectation. Artifacts `e2e-artifacts/20261217_152746`; log `/tmp/opencode/maestro-repaired-settings.log`. |
| `auth/expired-session.yaml` | 1 (flow) | Reached authenticated Profile/Settings but failed earlier at `"Developer" is visible` after the keyboard opened; artifacts `e2e-artifacts/20261217_152619`; log `/tmp/opencode/maestro-repaired-expired.log`. |

`home/home-render.yaml` still contains `"Order again from your history"` assertions for a zero-order seed and was not changed or run in this pass. `qa-reliability` independently reviewed the 23-file `.maestro/**` diff and device artifacts read-only and returned **APPROVE** for this scoped test-only local commit only (not approval of a green full suite, merge, push or release). QA verified path scope, YAML parsing, removed stale selectors, source-selector correspondence and claimed device pass/fail evidence, and flagged four known-red flows plus residual risks: `settings/logout.yaml:33-38` uses centered `scrollUntilVisible` on a bottom row Maestro cannot center despite visible bounds (`[41,1715][1039,1865]`); `settings/hub.yaml:33-36` still expects removed `"Wallet"`; `auth/invalid-auth.yaml:48` expects an error while local dev accepts `/auth/otp/send` with 200; `auth/expired-session.yaml:48-56` races keyboard occlusion of `Developer`; `smoke.yaml`'s heal block has a low residual `tab-home` mount/goBack timing risk; `home/home-render.yaml:46,134,137` still requires food-order history. QA did not run Maestro or device tests, and the remaining 100+ Maestro files were not run in this pass. QA's read-only review is not a substitute for the lead-executed runtime evidence above.

## 5. Acceptance matrix

| Area | Evidence at merged head | Result |
| --- | --- | --- |
| P0 session/identity lifecycle | `SecureAuthProvider.tsx` / `api-client` merge; focused 43 SecureAuthProvider tests, 21 infrastructure tests (earlier run), full verify `test:tsx` 295 tests, root 4,620 tests. Physical Moto G85: signed-out gate, dev sign-in, `/me` restore after force-stop/relaunch, logout confirmation to signed-out gate, cold relaunch remains signed out, re-sign-in and cold relaunch remain signed in (appendix 8). | Local tests and buyer device session/logout lifecycle pass; two approval-gated session findings remain (section 4.2); device account-switch and delayed-401 flows not run. |
| Metro import / Android bundle | `expo export --platform android --max-workers 1` exit 0, Hermes bundle emitted; native Gradle `:app:assembleDebug` exit 0 (final attempt), debug APK emitted (`app-debug.apk`, 71,093,022 bytes), installed and exercised on Moto G85 (Android 16/API 36) via Metro. | Bundle, native debug APK and buyer device launch/journey pass; release build not run. |
| Buyer identity binding | `buyerIdentity.ts`, identity-aware token/session generation, SecureAuthProvider tests. | Local tests pass; seed-buyer device sign-in/restore/logout pass; account-change device journey not run. |
| Checkout recovery | Candidate `checkoutError.ts` recovery tests included in root 4,620-test verify run. | Local unit tests pass; offline/process-death checkout device journey not run. |
| Support idempotency and linked-order authorization | Support service actor-key replay + fail-closed `canAccessOrder`; 56 support tests; monolith integration suite 257 tests including linked-order 403 evidence; `docs/openapi.yml` updated; migration chain/deploy/diff checks passed (section 4.2); partial `security-reviewer`/`data-migration-reviewer` static reviews. | Local unit + guarded real Postgres/Redis integration + migration execution pass; full independent security/migration sign-off and device support-retry run not completed. |
| P1 scheduled reopening / restaurant operations | Reconciled `App.tsx`/`order-ops.ts` owner-scoped flows; 281 restaurant-mobile tests and typecheck pass; independent `qa-reliability` static/unit seam review found no merge-introduced defect. | Local tests pass; restaurant device/time-based E2E and behavioral tests for `settlementFlight`, handover expiry and support-retry unmount/race not run. |
| Buyer Maestro flows | 23-file test-only repair under `apps/buyer-mobile/.maestro/**`; repaired `smoke.yaml`, `auth/login.yaml`, `auth/first-launch.yaml`, `auth/logout.yaml`, `auth/session-restore.yaml`, `home/home-deeplink.yaml` passed on Moto G85; independent `qa-reliability` read-only review APPROVE for scoped test-only local commit only; known stale failures (`invalid-auth`, `expired-session`, `settings/logout`, `settings/hub`, `home/home-render`) classified in section 4.2. | Smoke and six repaired auth/home/smoke flows pass on device; known-red/stale flows remain and full Maestro suite was not run. |
| Master safeguards preserved | Viewer binding + authorization before replay/write; generation checks at credential read and dispatch; logout/refresh/offline handling; token/queue storage locks; fail-closed pending queue parsing; partner account/support retry protections; guarded fixtures; non-blocking partner settlement refresh with `settlementFlight` fence; handover clock/expiry block retained. Buyer device verified session restore, logout gate removal and signed-out relaunch (appendix 8). | Local unit/integration/build + buyer device lifecycle + independent static restaurant seam review pass; full independent QA/security/localization/DevOps review and restaurant device run not completed. |

## 6. Decisions and residual risks

1. **Restaurant `App.tsx` conflict resolution is the highest-risk seam.** 55 conflict hunks were resolved manually. The resolution keeps the PR localized owner-scoped hardening and single-slot support retry confirmation model, while taking master's handover clock/expiry block and adding master's non-blocking partner settlement refresh with generation fencing. Master's per-key `supportRetryRef` / per-key alert UI and separate `boardLoadedAt` / `reconnecting` model were not retained; the PR `lastLoadedAt` staleness model and single-slot support banner are used. Independent `qa-reliability` static/unit review found no merge-introduced defect (281 restaurant-mobile tests and typecheck exit 0), but behavioral gaps remain (`settlementFlight`, handover expiry, support-retry unmount/race) and restaurant-mobile device/time-based verification was not run.
2. **Support schema/migration is untouched and approval-gated.** `20261217051000_support_case_actor_keys` remains as supplied by the candidate snapshot; no schema or migration was edited in reconciliation. The SQL contains `BEGIN; SET LOCAL lock_timeout = '5s';` a duplicate-row precheck and two non-concurrent `CREATE UNIQUE INDEX` statements, then `COMMIT;`. A mixed-writer rollout caution is **not** recorded in the migration; that was reviewer analysis. Lead verification on a fresh disposable database applied all 18 migrations and found no migration/schema diff, but did not prove lock-safe rollout on a populated production-scale table; owner/migration approval is still required.
3. **Session/identity findings are approval-gated.** (a) Live sequential check proved that after refresh returns a successor, logout with the pre-refresh access token returns 401 and leaves the successor access/refresh valid; this behavior is pre-existing in both reconciled parents. (b) Candidate-side restore validation clears stored tokens on `/me` network/5xx failure without queueing revocation and leaves tokens stored on a 1.5 s restore timeout. No auth/session code was changed; both require owner approval and specialist coordination (section 4.2).
4. **No live financial, customer or notification systems were contacted.** Integration tests used synthetic fixtures and disposable loopback Postgres/Redis only; device testing used a local monolith/Metro stack, synthetic seed buyer and disposable loopback Postgres/Redis (appendix 8).
5. **Buyer Maestro repair is test-only and independently reviewed as scope-only.** 23 files under `apps/buyer-mobile/.maestro/**` were repaired by `test-automation-engineer` and reviewed by the lead; no product, CI, lockfile or configuration path changed. Independent `qa-reliability` read-only review returned **APPROVE** for a scoped test-only local commit only (not full-suite/merge/push/release approval) and did not execute device tests. Repaired `smoke.yaml`, `auth/login.yaml`, `auth/first-launch.yaml`, `auth/logout.yaml`, `auth/session-restore.yaml` and `home/home-deeplink.yaml` passed on Moto G85. Known-red flows (`auth/invalid-auth`, `auth/expired-session`, `settings/logout`, `settings/hub`) and unchanged `home/home-render` still have stale/failing expectations or flow defects classified in section 4.2; the remaining 100+ Maestro files were not run.
6. **Not verified:** GitHub CI status/check links, external security clearance items #419/#456, full independent QA/security/data-migration/localization/DevOps certification, restaurant-mobile device journeys (including the 55-hunk `App.tsx` seam, support retry/settlement interaction, scheduled reopening timing and low-memory/TalkBack), buyer device account-switch/delayed-401/offline-checkout/support-retry flows, EAS/store submission, and production rollout/rollback execution.
7. **Rollout/rollback:** keep PR #409 draft until external checks, independent reviews and owner decisions complete. The merge and test/documentation edits exist only on local branch `integrate/pr409-reconcile-20261217`; nothing has been pushed or merged to any default branch. Abandoning the local branch reverts the reconciliation without affecting `master`.

## 7. Native Android build result appendix

Command run from `/home/bali/bali/faltu-project/.worktrees/pr409-integrate/apps/buyer-mobile/android`:

```bash
./gradlew --no-daemon --no-parallel --max-workers=1 \
  -Dorg.gradle.jvmargs='-Xmx1536m -XX:MaxMetaspaceSize=384m' \
  -Dkotlin.daemon.jvmargs='-Xmx1024m' \
  -PreactNativeArchitectures=arm64-v8a :app:assembleDebug
```

Attempts (all synthetic, no signing/upload/release action):

1. Wrapped in `timeout 1500`: exit **124** after 25 minutes. Log `/tmp/opencode/gradle-debug.log` ended in Kotlin compilation (`:expo-modules-core:compileDebugKotlin`, `:react-native-async-storage_async-storage:kspDebugKotlin`). No Gradle failure/`What went wrong` was logged.
2. Retry after warm caches: terminated when the server restarted while `:app:mergeExtDexDebug` and `:expo-updates:compileDebugKotlin` were in progress. Log `/tmp/opencode/gradle-debug2.log` ends with the daemon disappearing message; `:expo-updates:kspDebugKotlin` and dex/check tasks had run. No APK.
3. Retry: terminated when the server restarted while CMake native tasks were running (`:expo-updates:configureCMakeDebug[arm64-v8a]`, `:expo-updates:buildCMakeDebug[arm64-v8a]`, `:react-native-screens:buildCMakeDebug[arm64-v8a]`, `:app:buildCMakeDebug[arm64-v8a]`). Log `/tmp/opencode/gradle-debug3.log`; no APK.
4. Final retry with `--no-parallel --max-workers=1` and lowered Gradle/Kotlin JVM memory completed incrementally: **exit 0**, `BUILD SUCCESSFUL in 2m 16s`, 461 actionable tasks (38 executed, 423 up-to-date). Log `/tmp/opencode/gradle-debug4.log`. APK: `apps/buyer-mobile/android/app/build/outputs/apk/debug/app-debug.apk` — `file` reports `Android package (APK), with gradle app-metadata.properties`, size 71,093,022 bytes.

**Outcome: native debug APK build passed on the merged revision after warm-up.** This was a synthetic local debug build only; no APK was signed for release or uploaded to EAS/store. The emitted debug APK was installed locally on the physical test device described in appendix 8.

## 8. Physical Android device verification appendix

**Device:** `moto g85 5G`, serial `ZA22347M3M`, Android 16 / API 36. Installed synthetic debug package `app.faltu.buyer` versionName `0.1.0`, versionCode `1`, targetSdk 36, minSdk 24. The installed APK was built from source at `4214581c1`; the only commit added before testing was the report-only commit `54b98a236` (no source/app change).

**Local synthetic stack:** disposable `postgres:18-alpine` container `faltu409e2e-pg` on `127.0.0.1:15441` (database `faltudb_e2e409_test`), disposable `redis:8-alpine` container `faltu409e2e-redis` on `127.0.0.1:6394`, monolith on `http://localhost:3000` with `AUTH_DEV_LOGIN=1`, Metro on `:8081` with `EXPO_PUBLIC_DEV_LOGIN=1` and `EXPO_PUBLIC_API_URL=http://localhost:3000`, `adb reverse` for `tcp:3000` and `tcp:8081`, and synthetic seed buyer `11111111-1111-4111-8111-111111111111`. No production secrets, database, customer data or live PSP calls were used. After verification, monolith/Metro processes and adb reverse entries were stopped/removed, disposable containers were deleted, and the synthetic debug app remains installed on the test device.

**Passing device evidence:**

- `maestro test --device ZA22347M3M /tmp/opencode/maestro-final-journey.yaml` (worktree cwd) — **exit 0**, log `/tmp/opencode/maestro-final-journey.log`. Flow steps completed:
  - `launchApp clearState: true` → signed-out Home with `home-search-entry` and `home-signin`; Profile tab shows `auth-dev-login` gate.
  - Dev sign-in → profile `profile-stat-addresses` visible, `auth-dev-login` absent (`POST /auth/dev-login 200`, `GET /me 200` in `/tmp/opencode/e2e-monolith.log`).
  - Profile → Addresses (`profile-stat-addresses`) → seeded `address-saved-home` selection → Home; server calls included `POST /pins/:addressId/use 200` and `GET /serviceability 200`.
  - Home service switches: Grocery → `"Shop by category"` + `home-location-bar`; Food → `"Restaurants delivering here"`; Grocery → `"Shop by category"`.
  - Discover search: `search-input` → entered `butter` → cleared via `search-clear` → returned Home.
  - Cart tab: `"Your cart is empty|Bill details"` visible.
  - Profile scroll to `profile-logout` → logout confirmation `dialog-log-out` (`"Log out?"`) → `auth-dev-login` visible, `profile-logout` absent (`POST /auth/logout 200`).
  - Force-stop/relaunch signed out: `home-signin` visible, `profile-logout` absent (`GET /me 401` after cold launch).
  - Re-sign-in via `auth-dev-login` → signed-in profile; force-stop/relaunch: `home-signin` absent, `GET /me 304`, profile `profile-stat-addresses` visible and `auth-dev-login` absent.
- Supplemental temporary device flows also passed exit 0: `/tmp/opencode/maestro-signin-restore.log` (dev sign-in + cold relaunch restore) and `/tmp/opencode/maestro-logout.log` (logout confirmation + signed-out relaunch). Direct UI hierarchy checks confirmed long delivery-pin label wrapping and expected service screens.
- App logcat for the final journey showed the expected debug-only `push_registration_failed` warning (FCM `googleServicesFile` not configured) and no `FATAL EXCEPTION`.

**Pre-repair existing flow failures (historical, reported not hidden):**

- `maestro test` on existing `.maestro/smoke.yaml` — **exit 1**, artifact directory `e2e-artifacts/20261217_140053` and log `/tmp/opencode/maestro-smoke.log`: failed `"Shop by category|Order again from your history" is visible`. Root cause in UI hierarchy: signed-out Orders/Profile now render `AuthScreen` directly titled `"Welcome to Faltu"`, so `home/shared/auth.yaml`'s conditional `"Sign in to Faltu"` check is skipped, leaving the flow signed out.
- `maestro test` on existing `.maestro/auth/login.yaml` — **exit 1**, artifacts `e2e-artifacts/20261217_140418` and log `/tmp/opencode/maestro-auth-login.log`: failed waiting for `"Sign in to Faltu"` after tapping `tab-profile`, landing on `AuthScreen` (`"Welcome to Faltu"`, `auth-dev-login`). The corrected temporary flow with `auth-dev-login` and current screen selectors passed.
- Neither existing flow file nor `apps/buyer-mobile/src/nav/RootNavigator.tsx` was changed by the source reconciliation; these were pre-existing stale Maestro selectors. They were then repaired test-only under `apps/buyer-mobile/.maestro/**` as described in section 4.2 and below.

**Post-repair Maestro device results (23-file `.maestro/**` diff, no product code):**

- `env API_URL=http://localhost:3000 E2E_DEVICE=ZA22347M3M scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/smoke.yaml` (worktree root) — **exit 0**, passed in 1m49s, artifacts `e2e-artifacts/20261217_152307`, log `/tmp/opencode/maestro-repaired-smoke5.log`. Covers launch/auth gate, conditional saved-pin location heal, Grocery/Food round-trip (`home-service-food` → `"Restaurants delivering here|Restaurants on Faltu"` → `home-service-grocery` → `"Shop by category"`), search, cart and signed-out auth gate.
- `env API_URL=http://localhost:3000 E2E_DEVICE=ZA22347M3M scripts/e2e-buyer.sh apps/buyer-mobile/.maestro/auth/login.yaml` — **exit 0**, passed in 33s, artifacts `e2e-artifacts/20261217_145919`, log `/tmp/opencode/maestro-repaired-login2.log`.
- Subset batch from the same stack (`/tmp/opencode/maestro-repaired-subset.log`, artifacts `e2e-artifacts/20261217_151626`): `auth/first-launch.yaml` passed (24s), `auth/logout.yaml` passed (39s), `auth/session-restore.yaml` passed (46s), `home/home-deeplink.yaml` passed (1m16s). Same batch failures:
  - `auth/invalid-auth.yaml` failed waiting for `id: auth-error` after the local backend returned `200` and UI showed `"OTP sent to +919876543210"`; this stale local-dev expectation is not a repaired-selector regression.
  - `settings/logout.yaml` failed before the coordinate fix at `Account|Welcome to Faltu` (Profile tap landed outside tab bounds).
- Settings flows after replacing `point: "88%,93%"` with `id: tab-profile` (`/tmp/opencode/maestro-repaired-settings.log`, artifacts `e2e-artifacts/20261217_152746`): `settings/logout.yaml` reached Settings (hierarchy showed `settings-logout` at `[41,1715][1039,1865]`) but Maestro `scrollUntilVisible` failed to locate it; `settings/hub.yaml` failed waiting for stale `"Wallet"` text. Both remain reported failures.
- `auth/expired-session.yaml` (`/tmp/opencode/maestro-repaired-expired.log`, artifacts `e2e-artifacts/20261217_152619`) reached authenticated Settings but failed at `"Developer" is visible` after the keyboard opened.
- `home/home-render.yaml` still asserts the removed zero-order-history `"Order again from your history"` text and was not run or changed in this pass.

**Not run on device:** fresh non-seed account switch/account isolation device journey, delayed-401 rotation on device, offline checkout recovery, support-retry flow, remaining failing/stale Maestro flows above, restaurant-mobile journeys, TalkBack/accessibility traversal, low-memory testing and release/EAS builds.
