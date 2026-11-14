# Engineering Next Priorities — execution audit (2026-11-13)

**Status:** Partial — source-backed triage and one test-contract correction prepared; executable CI, PostgreSQL/Redis and device verification remain blocked.  
**Repository:** `mbaliram00-wq/faltu-project`  
**Base inspected:** `master` at `861535b4c54b4dfb031b0ce2dca1c9e5475f7291`  
**Execution branch:** `fix/payout-ratecard-journey-contract-20261113`

## 1. Decision

Do not start another Swiggy-inspired feature. The next work should prove the existing food and grocery fulfilment, payout safety and release gates. The largest blocker is still GitHub Actions runner allocation, not an observed application test failure.

## 2. Current evidence and merged work

The following PRs are merged into master:

| PR | Merged change | Current source verification | Runtime status |
|---|---|---|---|
| [#211](https://github.com/mbaliram00-wq/faltu-project/pull/211) | Buyer-mobile TSX tests and scoped TS/TSX lint coverage | Mobile workflow includes the TSX runner and buyer-mobile ESLint step | Not executed successfully on a runner |
| [#212](https://github.com/mbaliram00-wq/faltu-project/pull/212) | Removed unapproved hard-coded rider delivery compensation | `calculateWeeklySettlements` returns 409 `RIDER_RATE_CARD_NOT_CONFIGURED` if selected week has delivered rider assignments and no approved rate card exists; it rejects before settlement writes | Package tests authored; execution unavailable |
| [#213](https://github.com/mbaliram00-wq/faltu-project/pull/213) | Inventory discrepancy report now uses source OrderEvent time | `stuckOperations[].createdAt` is the latest matching terminal OrderEvent time, or `null` for legacy records | PostgreSQL integration test authored; execution unavailable |

The following PRs are open drafts and are not approved for merge:

- [#220 — CI/quality gates](https://github.com/mbaliram00-wq/faltu-project/pull/220): adds the required guarded demo-seed opt-in for isolated CI, adds `check:env-docs` to `pnpm verify`, and includes TSX in lint-staged matching. These changes are not on master yet.
- [#221 — moderation decision atomicity](https://github.com/mbaliram00-wq/faltu-project/pull/221): adds conditional pending-only review decisions and transactional result updates. The transaction, rollback and SLA race tests have not executed. Keep draft until exact-head package/integration tests pass.

## 3. P0 — GitHub Actions runner allocation

Issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open.

Recorded latest evidence:

| Run | Scope | Observed result |
|---|---|---|
| [43409958546](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43409958546) | master CI | gate, integration, Docker and aggregate fail before steps; zero runner / zero steps |
| [43432863712](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43432863712) | PR #220 CI | same pre-runner failure |
| [43433103094](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43433103094) | PR #221 CI | same pre-runner failure |
| [43455798173](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43455798173) | PR #224 earlier head | gate, integration, Docker and aggregate fail before steps; Expo skipped |
| [43456819928](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43456819928) | PR #224 latest head | gate, integration, Docker and aggregate fail before steps; Expo skipped |

This is not evidence that TypeScript, tests, Docker or integration code passed or failed. Those commands did not run. The connected GitHub integration cannot inspect or change repository/account Actions billing, hosted-runner entitlement or settings.

**Owner-side action:** inspect account/organization Actions billing and spending limits, repository Settings → Actions → General, policy restrictions and hosted-runner availability. Inspect the UI failure details. Re-run the exact current heads only after a real runner is assigned. Do not weaken the required aggregate, mark zero-step jobs successful or merge draft PRs on this evidence.

## 4. P0 — lifecycle contract drift discovered and corrected on this branch

The merged payout safety change (#212) conflicts with an older J1 integration assertion:

- Current payout service deliberately rejects a weekly batch with `409 RIDER_RATE_CARD_NOT_CONFIGURED` whenever the selected week contains delivered rider assignments without an approved rider rate card.
- The previous J1 test expected the same batch to create a non-zero rider settlement.
- That assertion was stale and would fail once the integration suite executes.

This branch changes J1 to assert the financial invariant: the food order reaches DELIVERED, payment remains CONFIRMED, rider assignment is preserved, and the weekly settlement endpoint fails closed with the expected error. It does not invent a rate or bypass the guard.

The same stale payout assumption existed in `scripts/demo-e2e.mjs`. The smoke previously deleted every weekly payout/clawback/settlement row, expected a hard-coded rider settlement, and manually marked a payout SUCCESS to exercise clawbacks. The branch replaces that with a fail-closed API assertion and before/after rider/partner settlement snapshots. It removes those direct PostgreSQL deletes and test-only payout status mutation; PSP financial reconciliation remains covered separately.

The following documentation is aligned with the source:

- `docs/API.md`
- `docs/API_CONTRACT_MATRIX.md`
- `docs/CONTEXT.md`
- `docs/IMPLEMENTATION_STATUS.md`
- `docs/research/swiggy-ecosystem/E2E_TEST_PLAN.md`

The E2E plan also corrects the F1 description: per-holder SOFT reservations are now a regression guard, not an open known collision defect.

## 5. Core lifecycle test inventory

Authored tests exist for the critical paths:

| Area | Existing evidence | Required execution |
|---|---|---|
| Food and grocery orders | `journeys.integration.test.ts` J1/J2; separate buyer, partner, picker and rider route tests | Real PostgreSQL/Redis HTTP integration; confirm J1 payout guard and J2 stock/pick/pack/delivery |
| Order concurrency | `order-cas-race.integration.test.ts` | Re-run competing valid/invalid status writes; confirm one event/version increment |
| Dispatch recovery | `dispatch-assignment-recovery.integration.test.ts`, watchdog and offline-sweep tests | Prove stranded assignment recovery and no double assignment |
| Inventory | `inventory.integration.test.ts`, `inventory-http.integration.test.ts`, `inventory-stress.integration.test.ts` | Prove reservation, replay, shortage, release and race invariants on disposable PostgreSQL |
| Payment/refunds | `refund-reconciliation.integration.test.ts`, `refund-order-outbox-worker.integration.test.ts` | Prove webhook replay, refund totals, idempotency, lease recovery and order side-effects |
| Buyer mobile | Buyer TSX suite and mobile workflow | Build, unit/TSX tests, scoped lint, Android debug APK, and moto g85 physical-device acceptance |
| Moderation | PR #221 proposed atomic/conditional review implementation | Package tests + PostgreSQL transaction/rollback + reviewer-versus-SLA race |

These are test definitions, not passing test results.

## 6. Exact execution order once runners are available

1. Merge/review PR #220 only after source review and assigned-runner verification. Verify the isolated integration DB seed receives `ALLOW_DEMO_SEED=yes`; the production/remote seed guard must remain intact. Ensure `pnpm verify` runs `check:env-docs`.
2. Run focused gates: `pnpm check:docs`, `pnpm check:api-contract`, `pnpm check:workspace`, `pnpm check:env-docs`, `pnpm check:migration-chains`.
3. Run focused package tests/builds for payout settlement, inventory, order, payment, dispatch, darkstore and moderation.
4. Run `pnpm test:integration` only with the guarded disposable `TEST_DATABASE_URL` and isolated Redis DB. No dev/prod database may be used.
5. Run the complete `pnpm verify`, then `pnpm demo:e2e` and `pnpm ws:smoke`.
6. Verify buyer, restaurant partner, picker/dark-store and rider flows on real role-scoped clients. For mobile changes, build/install and check Android 16 on the moto g85; include offline, permission denial, process death, retry and duplicate-action scenarios.
7. Keep payout transfer disabled until Finance/Operations approves a versioned effective-dated rider rate card and beneficiary controls. Keep moderation write actions disabled until the atomicity patch and audit requirements are verified.

For every run record branch/commit, exact command, exit code, workflow URL, job/step logs, database target class and device/app version. A green build is not a production sign-off by itself.

## 7. Explicitly not done

- No local repository checkout or shell was available through this GitHub-only session.
- No pnpm install, test, build, lint, database migration, PostgreSQL/Redis integration test or browser run was executed.
- No Android emulator or physical-device run was executed.
- No GitHub Actions runner policy, billing or branch protection setting was changed.
- No PR was merged and no production setting or live-money operation was changed.

## 8. Acceptance

The next release-readiness milestone is complete only when the runner-allocation issue is resolved, the exact current master revision has passing gate + integration + Docker + required aggregate evidence, the core food/grocery tests above execute without skips, and the relevant role apps pass device/browser acceptance.
