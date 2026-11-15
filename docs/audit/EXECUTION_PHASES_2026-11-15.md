# Engineering execution report — 2026-11-15

**Status: Partial** — scoped Admin Web source changes are in draft PR #234. Runtime CI, OpenCode permission probes, cross-application E2E and device acceptance remain unverified or blocked.

**Repository:** `mbaliram00-wq/faltu-project` (private)  
**Base:** `master` at `ae5095742ae463eafc6415324387e48f7c082286`  
**Work branch:** `fix/admin-web-focus-safe-render-20261115`  
**CI-evaluated code head:** `5a0f8f4795f167c5ea3c05e6c74a994cea296d7e`  
**Review PR:** [#234 — Admin Web focus and stale-response hardening](https://github.com/mbaliram00-wq/faltu-project/pull/234) (draft, not merged)

---

## Executive result

| Phase | Result | Evidence |
|---|---|---|
| 1. CI recovery | **Blocked** | PR #234 latest inspected CI run #1946 ended with all required jobs failed before any step; logs returned `BlobNotFound`. Existing issue #54 remains open. |
| 2. Agent runtime verification | **Blocked** | Screenshot shows static checks for 20 profiles and 180/180 instruction checks. Checker source explicitly states it does not execute OpenCode. CLI is unavailable in this environment. |
| 3. Admin Web hardening | **Source changes prepared** | Seven files changed in draft PR #234; added regression test declarations and updated test catalog. No tests/build have executed on this head. |
| 4. Whole-ecosystem verification | **Not executed** | No current-head app builds, browser E2E, PostgreSQL/Redis integration or Maestro/device runs were available. |
| 5. Release-readiness reconciliation | **Completed as a source/issue review** | Remaining blockers recorded below. Faltu is not certified production-ready. |

## Phase 1 — CI reliability

The repository workflow defines a full `pnpm verify` gate, PostgreSQL/Redis integration job, Docker builds and a required aggregate. The Expo Android matrix is conditional for SDK migration pull requests.

For CI-evaluated PR head `3348a788166880154bc6ad165e04e418115801e8`, GitHub reported workflow run [#1946](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43659723592):

| Job | Conclusion | Reported steps |
|---|---|---:|
| `gate (24)` | failure | 0 |
| `integration` | failure | 0 |
| `docker` | failure | 0 |
| `Required CI result` | failure | 0 |
| `expo-sdk58-android` | skipped | 0 |

Job-log requests returned `BlobNotFound`. Therefore this run provides no evidence that TypeScript, tests, integration, Docker or build commands ran, and it does not establish a source-code test failure. It is consistent with the existing runner-allocation incident tracked in [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54); the precise scheduler/account cause remains unknown.

**Owner-side actions still required:** inspect repository and organization Actions policy, hosted-runner eligibility, billing/spending controls and workflow annotations; run a minimal workflow; then require an exact-head green gate, integration and Docker result. The repository governance issue [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) records that master protection and required-check enforcement were not active at its latest evidence point. This execution did not alter GitHub Actions policy, billing, branch protection or workflow definitions.

## Phase 2 — Agent runtime verification

The supplied terminal screenshot reports:

- `pnpm check:agents`: 20 profiles passed.
- `pnpm check:agent-instructions`: 180/180 passed.
- `pnpm check:monorepo`: zero failures and 17 warnings.

These are static checker results from the screenshot, not results executed in this session. The repository's `.opencode/agents/README.md` and `docs/scripts/check-agent-instructions.mjs` explicitly state that static checks do not prove OpenCode discovery or runtime permission enforcement.

Required runtime probes remain:

1. `opencode --version` and `opencode agent list` on the supported local CLI.
2. In a disposable worktree, test representative allow, ask and deny cases for file reads/edits, shell commands, delegation and external-directory access.
3. Verify secret-file denials, approval-gated shared files, read-only reviewer roles and the coordinator's explicit child-agent allowlist.

OpenCode is not installed or exposed by the tools available in this execution environment. PR #233 already contains agent-ownership work; it was left untouched. No agent was represented as having executed a task in OpenCode.

## Phase 3 — Admin Web hardening

Draft PR #234 contains source changes limited to Admin Web, its tests and the test catalog.

Changes prepared:

- Preserve all identified input, textarea and select drafts across root rerenders; preserve the active text selection and focus separately.
- Add accessible modal dialog names/descriptions, initial focus, Tab/Shift+Tab containment, Escape dismissal, return focus to the invoking control and an inert/aria-hidden background while the dialog is open.
- Associate the Admin Web labels with their respective controls.
- Escape shortened identifiers before inserting them into HTML and escape dynamic identifier title attributes.
- Guard refresh and moderation results against older overlapping requests and invalidate pending refresh work on logout/session expiry.
- Apply request-generation checks to operations metrics and service-health polling.

Static inspection of the current branch found:
- Zero labels in `apps/admin-web/src/main.ts` missing a `for` association.
- Zero `short()` interpolations in the main HTML template that bypass the `shortHtml()` escaping wrapper.
- Test declarations in `main.test.ts`: 10; in `sections/ops-section.test.ts`: 18.
- `docs/TEST_CATALOG.md` reflects those counts.

These are source inspections only. The targeted tests, TypeScript build, browser keyboard checks and full verification have **not** run. PR #234 is deliberately still draft. Its required execution includes:

```bash
pnpm --filter @faltu/admin-web test
pnpm --filter @faltu/admin-web build
pnpm check:docs
pnpm verify
```

Browser acceptance must cover modal open/focus, Tab wrap in both directions, Escape, focus restoration, preservation of multiple unsaved form values, caret position and stale response ordering.

## Phase 4 — Whole ecosystem verification

The implementation-status inventory dated 2026-11-13 records 20 direct app workspaces: nine web apps, nine Expo mobile apps and two TypeScript domain shells. Workspace existence and source presence are not proof of end-to-end behavior.

No whole-system tests or app builds were executed in this session. Required verification remains role- and flow-specific:

- Buyer: grocery and restaurant discovery, serviceability, cart/quote, checkout/payment, tracking, cancellation, refund and support.
- Restaurant partner/kitchen: acceptance, prep, menu availability, pause/resume and order recovery.
- Picker/dark-store: reservations, picklist, substitutions, packing, handoff and offline retry.
- Rider: eligibility, offer/assignment, GPS freshness, navigation fallback, delivery proof and COD.
- Support/manager/admin/supplier: least privilege, store/tenant isolation, auditable actions, inventory and financial exception handling.

Each surface still requires loading, empty, error, stale, offline, denied-permission, session-expiry, retry, duplicate-action, accessibility and low-end Android coverage. Keep Food and Grocery fulfilment behavior separate. Open items include the route-role/provisioning audit (#32), mobile SDK/native migration (#92), and broader lint coverage (#208).

## Phase 5 — Release-readiness reconciliation

The following open issues represent release gates or material engineering work, not completed tasks:

| Issue | Remaining concern |
|---|---|
| [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) | GitHub Actions runner allocation; exact-head CI evidence absent |
| [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) | Protect master and enforce verified pull-request policy |
| [#31](https://github.com/mbaliram00-wq/faltu-project/issues/31) | Verified server-side payout beneficiary binding; keep live payout disabled |
| [#229](https://github.com/mbaliram00-wq/faltu-project/issues/229) | Request-scoped idempotency/recovery for post-checkout add-items and payment/stock side effects |
| [#145](https://github.com/mbaliram00-wq/faltu-project/issues/145) | Execute durable Support refund authorization/concurrency tests against disposable PostgreSQL/Redis and CI |
| [#92](https://github.com/mbaliram00-wq/faltu-project/issues/92) | Staged Expo/native migration and per-app/device acceptance |
| [#208](https://github.com/mbaliram00-wq/faltu-project/issues/208) | Expand lint coverage over shipping web/mobile and high-change backend code |

No production database, customer data, inventory, live PSP, payouts or dispatch operations were accessed or changed. Do not enable live money movement based on this source review.

## Execution environment and limitations

- Repository inspection and writes were performed through GitHub on a separate branch; there was no local checkout.
- The available container reports Node `v22.16.0`; the root package requires Node `>=24.3.0` and pnpm `>=10.33.0`.
- `pnpm` and `opencode` are not installed in the container.
- No disposable PostgreSQL/Redis test environment, browser automation session, emulator or physical-device session was available here.
- CI for the PR head did not execute any job step, so it cannot substitute for these missing runtime checks.

## Handoff

1. Resolve #54 and #154 through repository/account settings, then obtain exact-head green CI evidence.
2. Run PR #234's targeted test/build/docs commands and keyboard/browser acceptance; keep the PR draft until these pass.
3. Run OpenCode CLI discovery and allow/ask/deny probes in a disposable worktree.
4. Execute the app-role, PostgreSQL/Redis integration and physical-device matrix before calling release readiness complete.
5. Keep #31, #229, #145 and other safety/correctness issues open until their documented acceptance criteria are met.

**Final status:** Phase 3 source work is prepared in draft PR #234. Phases 1 and 2 are blocked by external runtime/settings availability; phase 4 is not executed; phase 5 confirms outstanding release blockers. No full-phase completion or production-readiness claim is made.
