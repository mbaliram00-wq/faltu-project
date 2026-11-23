# Application portfolio cleanup — independent audit

**Audit date:** 2026-11-22  
**Status:** Partial — source and GitHub Actions metadata audited; exact-head runner-backed acceptance still blocked  
**Target:** [draft PR #295](https://github.com/mbaliram00-wq/faltu-project/pull/295), branch `cleanup/app-portfolio-consolidation`  
**Source revision reviewed:** `581bb237036be7b982804fb62f70835fda789b11` against `master` `daa5b9ac271e6fdf654f9df985ea00a987c93db2`

> **Post-merge status reconciliation — 2026-11-23:** [PR #295](https://github.com/mbaliram00-wq/faltu-project/pull/295) was merged on **2026-11-22 12:44 UTC** (merge commit `bdb79df533629a44becd8e1b0da533a46fce57fa`), now an ancestor of inspected `master` `196661a3d361af8202dbc3f424e7d0b3ba93ff65`. References below to an *open draft* or *do not merge* describe the **frozen audit state at the earlier revision**, not the current PR status. **Merged source does not mean release-ready.** Supplier WebSocket/session sequencing fixes are present in current code; independent PostgreSQL/Redis, browser, staff-role parity, Android and exact-head CI verification remain outstanding. Actions runner execution is tracked under [issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54). This reconciliation used GitHub source/metadata only; no local tests or device checks were executed.


## Executive finding: do not merge

The intended consolidation is reasonable for a Bihar-first product restricted to restaurant delivery and grocery/quick commerce, but it **is not production/release ready**. The review identified two P0 release gates and two actionable P1 supplier-console defects, plus incomplete browser and mobile parity evidence. The PR was **draft, open, unmerged, with no submitted reviews**, **265 changed files and 100 commits** when inspected.

This is an independent review, not a claim that the specialist agent profiles or REA harness ran. No local checkout, native emulator/device or database was accessible in this GitHub-only audit. The PR description reports some local sandbox tests on a prior revision; this review did **not** independently reproduce those results.

## Confirmed structural facts

- **Retained app workspaces:** seven web (`admin-web`, `buyer-web`, `dark-store-web`, `manager-web`, `restaurant-web`, `supplier-web`, `support-web`) and five native (`buyer-mobile`, `dark-store-mobile`, `delivery-mobile`, `picker-mobile`, `restaurant-mobile`). Two shared application libraries (`buyer-app` and `delivery-app`) remain.
- **Proposed deletions:** `admin-mobile`, `manager-mobile`, `support-mobile`, `supplier-mobile`, `picker-web` and `rider-web`. The first three removed mobile clients contained substantive code, not just empty scaffolding. See [role-parity matrix](APP_PORTFOLIO_PARITY_2026-11-21.md). No final parity sign-off is recorded.
- **Workspace integrity from source:** all fourteen app package manifests have matching `pnpm-lock.yaml` importers and required active Make targets. Root `package.json` parses. `pnpm-workspace.yaml` includes the intended app and package globs.
- **Repository hygiene from source:** inspected recursive tree had **2,410 tracked blobs**, no obvious tracked root screenshot, `node_modules`, `dist`, `.apk`, `*.tsbuildinfo` or `*.log` artifacts. This is a path scan, **not** a successful execution of `pnpm check:repo-hygiene`.
- **Backend invariants in source:** no PR deletion in `apps/backend`, `packages/db` or operational `packages/modules` (the shared web-token test changed). Supplier routes maintain partner/admin creation and store-scoped receipt authorization; `service.ts` retains transaction/idempotent receipt application. Canonical order state machine and money/order persistence files were not deleted. These facts do not prove deployed correctness.

## Findings and evidence

### P0-01 — Current-head CI has no executed checks; merge blocked

On SHA `581bb237036be7b982804fb62f70835fda789b11`, GitHub reported:

| Workflow | Run | Jobs | Assigned runners | Jobs with executed steps | Result |
| --- | --- | ---: | ---: | ---: | --- |
| CI | [44975299716](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44975299716) | 5 | 0 | 0 | failure |
| Mobile CI | [44975299790](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44975299790) | 10 | 0 | 0 | failure |
| Security | [44975299701](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44975299701) | 5 | 0 | 0 | failure |

No checkout, frozen installation, test or Gradle step is demonstrated in these runs. Their failure **does not diagnose a code defect or imply a test pass**. The runner root cause is unknown: [issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open.

**Owner:** DevOps + repository owner. **Acceptance:** runner allocated; exact-final-head `pnpm install --frozen-lockfile`, `pnpm verify`, `pnpm check:monorepo`, guarded PostgreSQL/Redis integration, Android APK artifact builds and Security checks produce real logs, nonzero on failure.

### P0-02 — Functional parity for deleted staff clients not proven

The six proposed removals eliminate real operational interfaces. Existing source-level API-name overlap in retained web/mobile clients **is not proof of the same authorization, refund, inventory, dispatch or support outcomes**.

- `admin-mobile` → `admin-web`: privileged refunds, cancellation, dispatch and config.
- `manager-mobile` → `manager-web`: facility stock, dispatch, tenant scope and override confirmation.
- `support-mobile` → `support-web`: case-first refunds, welfare/escalation, revocation and recovery.
- `supplier-mobile` → `supplier-web`: receiving, pricing, settlements, notifications and field device usability.
- `picker-web` → `picker-mobile`: barcode, substitutions, partial pick, offline resume and no-device fallback.
- `rider-web` → `delivery-mobile`: food/grocery rider offers, location, COD, handoff and welfare.

**Owner:** Product Architect, respective role owners, independent QA/Security. **Acceptance:** action-level before/after matrix and real permission-denied, stale-response, offline/retry and keyboard/device tests; prove a safe fallback or restore any uniquely required removed surface. Do not merge for app-count reduction alone.

### P1-01 — Supplier live WebSocket is not reconnected after OTP or session restoration

[Supplier main](../../apps/supplier-web/src/main.ts) calls `connectOpsSocket({...})` once during module initialization while `token` is initially `''`. [Shared socket implementation](../../packages/utils/src/ws.ts) returns without opening when `getToken()` is empty. OTP verification and `restoreBrowserSession()` populate `token` **later**, but the returned socket object's `reconnect()` is not invoked. Consequently the supplier event subscription does not start after successful login in this code path; the two-minute polling fallback is all that remains.

**Owner:** Frontend Web + QA. **Fix:** retain the `OpsSocket` handle, call `reconnect()` on authenticated token rotation and after a successful session restore, close or reconnect without credentials on logout/role revocation. **Acceptance:** an injected fake WebSocket sees no unauthorized connection before login, one authenticated subscription after login, a new authorized subscription after account switch, and no old-session events after logout.

### P1-02 — Concurrent supplier session responses may commit in the wrong order

[Supplier `refresh()`](../../apps/supplier-web/src/main.ts) checks the session identity and increments `authEpoch` **after** awaiting `api.me()`. The epoch is also checked only after a subsequent store data fetch. If two `/me` responses from different sessions arrive in reverse order (account switch, cookie change, logout race), the older response can still become the newest `me` and publish the former store scope; the epoch mechanism does not guard the first asynchronous boundary. The code has no monotonically increasing request sequence or `AbortController` for the initial identity fetch.

This is a **source-derived potential race**, not a verified data leak. It warrants an auth/tenant security review before accepting the consolidation.

**Owner:** Security + Frontend Web. **Fix:** invalidate outstanding refreshes at session transition, track an independent `/me` request sequence captured before network I/O, and apply session/store snapshots only for the latest authorized identity. **Acceptance:** deferred-response tests reorder account A/B login, logout and slow store reads; no former-tenant detail may be rendered for the new account.

### P1-03 — Supplier receiving still needs real idempotency and browser acceptance

The new `canConfirmReceipt` helper rejects cross-store, invalid and stale quantity actions; server-side receipt claim and stock application use persisted receipt IDs. These are useful safeguards. However [supplier UI tests](../../apps/supplier-web/src/main.test.ts) exercise shell, sign-in entry and OTP send, **not** completed OTP verification, logout/cookie revocation, lost receipt HTTP response, pending receipt reconciliation or storage failures. Helper unit tests cannot prove server financial/physical inventory exactly-once behavior.

**Owner:** Fulfilment + Backend + QA. **Acceptance:** disposable DB/Redis test for request → pending receipt → applied stock → committed receipt; retry same `receiptId`, deny wrong store/role, inject lost response and storage denial, assert exactly one stock credit or an explicit pending state. Browser-specific CSRF and SameSite must be checked.

### P2-01 — Environment inventory contains historical nonexistent service paths (pre-existing)

[docs/ENV.md](../ENV.md) still points at eight `apps/backend/{catalog,dispatch,logistics,notification,order,payment,payout,support}/.env.example` files. None exist in **either** `master` or the draft tree. These are a **pre-existing documentation problem**, not damage caused by PR #295. `check-env-docs.mjs` checks variable names only; it does not check that documented source paths exist.

**Owner:** Docs + Backend. **Acceptance:** reconcile the environment source-path column with the actual monolith/WS/native env examples, preserving historical details in separately labeled architecture history.

### P2-02 — Test inventory is not test execution

The test catalog and additional regression suites are source artifacts. The PR description mentions earlier local sandbox test passes, but independent exact-head runner logs remain absent. The current unit/integration catalog should not be used as a readiness percentage. Test-covering files do not replace browser, device or database acceptance.

**Owner:** QA + DevOps. **Acceptance:** logs, exit codes, measured coverage and artifacts tied to the **final** commit, with deviations recorded.

## Cleanup decisions

**Keep:** supplier-web receiving until parity approved; all source-backed backend domains, supplier receipt and inventory ledgers, order state machine, Prisma migrations, lockfile and native resources; original curated screenshot evidence. **Do not delete further apps or privileged actions to improve file-count metrics.**

**Fix before merge:** P0 runner and P0 role parity, P1 supplier live subscription and session-ordering race, and the receipt/browser acceptance matrix. **Defer:** pre-existing stale documentation references, noncritical UI polish and optional standalone grocery/rider clients.

## Mandatory final evidence

1. Real GitHub runner and exact-head frozen install, all gates, security, native and integration (no `runner_id=0` runs counted).
2. Independent inspection of all changed/deleted app workflows and restore-or-retain decision for every unique privileged capability.
3. Supplier browser OTP sign-in, session refresh, logout, CSRF, role denial, A/B store isolation, WebSocket reconnection and offline/error/retry tests.
4. Receipt idempotency and inventory reconciliation in an isolated disposable database.
5. Buyer Food/Grocery checkout through kitchen/picker, rider handoff, payment/refund, support and tracked notifications on low-end Android plus desktop/mobile browsers.
6. Final diff review, documented test commands/SHA, reviewer sign-off, rollback plan and then manual merge authorization.

**Conclusion:** Source-level cleanup is broadly consistent, but **PR #295 remains draft and blocked**. This audit made no application-code deletions and did not simulate passing tests. Specialist agent profiles were available as repository files, but no external specialist process or REA harness was launched.

## Execution update — 2026-11-22

**Current status: source changes implemented on draft PR #295; exact-head runtime verification still blocked.** This update supplements, rather than rewrites, the findings from the frozen audit head.

| Priority | Source remediation | Status |
| --- | --- | --- |
| P1-01 Supplier WebSocket | Retained the `OpsSocket` handle, reconnect on valid OTP sign-in and successful refresh-cookie restoration, close the old authenticated socket when `clearSession()` runs | **Source-fixed; browser regression authored, not executed** |
| P1-02 Session race | `refreshSequence` is captured *before* `api.me()`, with current account epoch checks at the first and second network boundaries; stale supply/receipt responses are sequenced; changed account/store cookie requires fresh sign-in rather than reuse of prior WebSocket bearer | **Source-fixed; deferred-response regression authored, not executed** |
| P1-03 Receipt retry | Added mocked-browser cases for unavailable durable receipt-ID storage, lost receipt response and retry with the same `receiptId`; backend request/receipt store guard and transaction unchanged | **Browser unit coverage authored; real Postgres and browser acceptance pending** |
| P0-02 Deleted role parity | Added a *static source-call* test for retained admin, manager, support, supplier, picker and delivery entry points | **Not signed off; device/browser/role boundary parity pending** |
| P2-01 Stale environment inventory | Replaced deleted standalone backend `.env.example` paths in the historical inventory and extended `check-env-docs.mjs` to reject missing referenced example files | **Source-fixed; gate execution pending** |
| P0-01 / P2-02 Test execution | Added/updated suite entries in `docs/TEST_CATALOG.md`; did not disable CI and did not alter runtime/build checks | **Blocked by Actions runner allocation, issue #54** |

**Preserved invariants:** no HTTP, money, order state-machine, supplier receipt service, inventory algorithm, payout or migration code was altered in this execution. Server-side roles and receipt IDs remain authoritative. The app portfolio remains seven web, five Android, and two shared app libraries.

**Independent acceptance still required:** checkout and fulfilment of both verticals, cross-role and cross-store auth, cookie/CSRF/logout, live WebSocket lifecycle, receipt pending/replay/failure with a disposable database, five Android builds, physical-device checks, and the exact final head's full gate outputs. None of these is claimed passing by source readback. Repository agent profiles were not invoked as independent specialists; REA runtime was not authorized or run.
