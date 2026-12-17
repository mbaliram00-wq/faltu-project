# PR #409 reconciliation and verification report — 2026-12-17

**Status:** Partial — local repository, unit, integration, schema, Android Metro bundle and native Android debug APK verification completed; GitHub CI, security clearance, independent reviews, device journeys and release actions were not run or verified.

**Owner:** `faltu-lead` (local coordinator).

**Worktree:** `/home/bali/bali/faltu-project/.worktrees/pr409-integrate`

**Branch / head:** `integrate/pr409-reconcile-20261217` — merge commit `2bf3344d4c353d66f40dff3803191569336aae0e`; first parent candidate snapshot `f3a1772e4753085618ccac8138f0cb4fa320b46d`; merged `origin/master` `e5fd66f78d645f44282c789cabe328930f7db1f7`; merge base `e6168545892e7a8725148e64a7ac84a0287f9a9b`.

**Disposition:** Local commits only. Nothing pushed. PR #409 remains a draft. The main workdir `/home/bali/bali/faltu-project` was left untouched. No production secrets, production databases, real customer data, live PSP calls, payout transfers or production dispatch actions were accessed.

## 1. Goal and scope

Reconcile the PR #409 candidate changes (six fixes summarised in the PR #409 status report: P0 session/identity, Metro import, buyer identity, checkout recovery, support idempotency, P1 scheduled reopening) with the newer `origin/master` changes across the 16 conflicted paths, preserve both the candidate fixes and master's newer safeguards, and run local verification against the exact merged revision.

Non-goals and exclusions:

- No push, default-branch merge, force-push, release or deployment.
- No live PSP, payment, payout, customer-notification or production dispatch actions.
- No migration/schema edits; `packages/db/prisma/migrations-baseline/20261217051000_support_case_actor_keys/migration.sql` remains as supplied by the candidate and is approval-gated.
- No device/emulator journeys (no adb device attached) and no EAS/play-store actions.

## 2. Agents actually invoked

- Earlier in this session: `mobile-ux-engineer` and `backend-data-engineer` were delegated bounded conflict-resolution sub-tasks. Both reached max steps and returned **partial** handoffs; their summaries were not treated as verification and no follow-up turns were sent.
- This reconciliation/report pass: `faltu-lead` only (coordinator edits, command execution and reporting). No independent `qa-reliability`, `security-reviewer`, `data-migration-reviewer`, `localization-accessibility-reviewer` or `devops-observability` pass was executed, so their sign-off remains pending.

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
| 17 | `pnpm check:docs` (after adding this report and the lessons entry) | 0 | All critical docs/link/status checks passed (`/tmp/opencode/check-docs-after-report2.log`, 1,463 lines; first try timed out at 300 s while the Gradle build was competing for resources). No broken links or missing status findings. |

Integration infrastructure was provisioned exclusively for this run: disposable Docker containers `postgres:18-alpine` on `127.0.0.1:15440` (database `postgres`, test database `faltu_test_409i` created by the guarded harness) and `redis:8-alpine` on `127.0.0.1:6393`. Both containers were removed with `docker rm -f` after the run. No working or remote database was used.

Known non-failing warnings observed:

- `pnpm verify`'s API contract check reports 2 warnings for source routes `GET /stores/:storeId/support-cases/:id` and `DELETE /stores/:storeId/support-cases/:id` not present in OpenAPI (in `packages/modules/catalog/src/routes.ts`); 0 failures. Follow-up documentation decision needed if these partner support-case routes are to be published.
- `git diff --cached --check` reported pre-existing whitespace findings in `docs/SETUP.md:3` (trailing whitespace) and `docs/audit/PR425_EXECUTION_TRACKER.md:945` (blank line at EOF) carried by the merge; not changed in this pass.

## 5. Acceptance matrix

| Area | Evidence at merged head | Result |
| --- | --- | --- |
| P0 session/identity lifecycle | `SecureAuthProvider.tsx` / `api-client` merge; focused 43 SecureAuthProvider tests, 21 infrastructure tests (earlier run), full verify `test:tsx` 295 tests, root 4,620 tests. | Local tests pass; device/session-expiry journeys not run. |
| Metro import / Android bundle | `expo export --platform android --max-workers 1` exit 0, Hermes bundle emitted; native Gradle `:app:assembleDebug` exit 0 (final attempt), debug APK emitted (`app-debug.apk`, 71,093,022 bytes). | Bundle and native debug APK verification pass; device journeys unavailable. |
| Buyer identity binding | `buyerIdentity.ts`, identity-aware token/session generation, SecureAuthProvider tests. | Local tests pass; account-change device journey not run. |
| Checkout recovery | Candidate `checkoutError.ts` recovery tests included in root 4,620-test verify run. | Local unit tests pass; offline/process-death device journey not run. |
| Support idempotency and linked-order authorization | Support service actor-key replay + fail-closed `canAccessOrder`; 56 support tests; monolith integration suite 257 tests including linked-order 403 evidence; `docs/openapi.yml` updated. | Local unit + real Postgres/Redis integration pass; independent security/QA review not run. |
| P1 scheduled reopening / restaurant operations | Reconciled `App.tsx`/`order-ops.ts` owner-scoped flows; 281 restaurant-mobile tests pass; typecheck and verify pass. | Local tests pass; device/time-based E2E not run. |
| Master safeguards preserved | Viewer binding + authorization before replay/write; generation checks at credential read and dispatch; logout/refresh/offline handling; token/queue storage locks; fail-closed pending queue parsing; partner account/support retry protections; guarded fixtures; non-blocking partner settlement refresh with `settlementFlight` fence; handover clock/expiry block retained. | Local unit/integration/build pass; independent review not run. |

## 6. Decisions and residual risks

1. **Restaurant App.tsx conflict resolution is the highest-risk seam.** 55 conflict hunks were resolved manually. The resolution keeps the PR localized owner-scoped hardening and single-slot support retry confirmation model, while taking master's handover clock/expiry block and adding master's non-blocking partner settlement refresh with generation fencing. Master's per-key `supportRetryRef` / per-key alert UI and separate `boardLoadedAt` / `reconnecting` model were not retained; the PR `lastLoadedAt` staleness model and single-slot support banner are used. This needs independent `qa-reliability` and on-device verification before merging.
2. **Support schema/migration is untouched.** `20261217051000_support_case_actor_keys` and related migrations from the candidate snapshot remain as supplied; schema/migration/approval gates were not bypassed. The lock-timeout/mixed-writer rollout caution recorded in the migration remains applicable.
3. **No live financial, customer or notification systems were contacted.** Integration tests used synthetic fixtures and disposable loopback Postgres/Redis only.
4. **Not verified:** GitHub CI status/check links, security clearance items #419/#456, independent QA/security/data-migration/localization/DevOps reviews, real-device journeys (Moto G85, low-memory, TalkBack, process death, delayed 401 account switch, opaque login, terminal replay, closed-store correction, repeated support submissions, scheduled reopening), EAS/store submission, and production rollout/rollback execution.
5. **Rollout/rollback:** keep PR #409 draft until external checks and independent reviews complete. The merge exists only on local branch `integrate/pr409-reconcile-20261217`; nothing has been pushed or merged to any default branch. Abandoning the local branch reverts the reconciliation without affecting `master`.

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

**Outcome: native debug APK build passed on the merged revision after warm-up.** This was a synthetic local debug build only; no APK was signed for release, installed on a device or uploaded to EAS/store.
