# Ecosystem Baseline (Phase 0)

**Date:** 2026-11-06
**Work performed on:** branch `chore/reconcile-master-20261107` @ `a689f6a2` (= local branch head of open PR #165)
**Nature:** Phase 0 is read-only. No source code was changed in producing this file (docs only).

**Status: Implemented (Phase 0 of the master correction specification)**

---

## 1. Source-tree truth (verified on this HEAD)

| Fact | Evidence |
|---|---|
| Root stack | Node `>=26.0.0`, pnpm `10.33.0` (`packageManager`), vitest 4.1.10, ESLint 10, TypeScript (`typescript@npm:@typescript/typescript6@^6.0.2` + `@typescript/native` alias to TS `^7.0.2` — dual-version setup), Husky + lint-staged |
| Lockfile | `pnpm-lock.yaml`, `lockfileVersion: '9.0'`; `autoInstallPeers: true` |
| Workspaces | `apps/*`, `apps/backend/*`, `packages/**/*` |
| Applications | 20 app workspaces: 9 Vite web (`*-web`), 9 Expo mobile (`*-mobile`), 2 TS domain shells (`buyer-app`, `delivery-app`) |
| Backend | `apps/backend/monolith` (Express edge, all mounts in `src/server.ts`), `apps/backend/ws-gateway` |
| Packages top-level | 6: `analytics`, `api-client`, `ai-gateway`, `db`, `types`, `utils` |
| Module packages | **24 on disk** (`packages/modules/*`): ads, cart, catalog, compliance, config, darkstore, dispatch, eta, event-bus, images, inventory, map-match, moderation, notification, order, payment, payout-settlement, returns, rider-onboarding, risk-engine, supplier, support, web-tokens, webhooks |
| Expo / RN | All 9 Expo apps: `expo ~58.0.22` + `react-native 0.88.1`; React pinned `19.3.0` via root pnpm overrides for 8 mobile workspaces |
| Config style | Expo `app.json` contains no `sdk` fields; SDK effect is transitively set by the `expo` dependency version. `buyer-mobile` uses `app.config.ts` instead of `app.json` (only such app) |
| CI workflows | `ci.yml` (push + PR → jobs: `gate`, `expo-sdk58-android`, `integration`, `docker`, plus `required` aggregate); `e2e-mobile.yml` (`workflow_dispatch` → `smoke` only) |

**Doc-vs-code divergences found:**
- `AGENTS.md` says "23 domain packages"; disk has **24** (adds `event-bus`, `eta`, `map-match`, `rider-onboarding`, `web-tokens`, `images`, `moderation` etc. — count is stale in both directions). Code wins.
- Root `verify` chain runs `check:workspace`, `check:api-contract`, `check:hook-order`, `check:docs` but **not** `check:env-docs`; only `check:monorepo` includes it. An env-doc change can pass `pnpm verify` — record for Phase 7.

## 2. Master reconciliation state (the dominant baseline fact)

```
merge-base            59fee7de   (last master referenced by the 2026-11-06 addendum)
local  master         27769b3a   59fee7de + 6 verified fixes (STALE: behind origin/master by 64 commits)
origin master         b099ba9f   59fee7de + 64 commits (PRs #161–#163 merges + test catalog regen)
PR #165 branch (HEAD) a689f6a2   b099ba9f + 6 fixes cherry-picked oldest-first + 1 docs commit
git math: HEAD..origin/master = 0 commits  |  origin/master..HEAD = 7 commits
```

PR #165 `docs/audit/PR_OVERLAP_MATRIX.md` details the supersession plan. Branch `backup/pre-reconcile-20261107` preserves the pre-reconcile local master.

## 3. Verification evidence ledger (separation of states honored)

| Gate | Claimed evidence | Executed-on-this-head state |
|---|---|---|
| `pnpm test` unit | PR #165 body: 3238 passed / 1 skipped / 0 failed at `a66e5293` | Claimed local evidence; no fresh in-task run this phase |
| `pnpm typecheck` / `pnpm build` | PR #165 body: exit 0 | Claimed local evidence |
| `pnpm test:integration` | PR #165 body: 134/134 (run 1); run 2: 1 load-order flake in `webhooks.delivery` 45s-lease scenario, isolated rerun 4/4 | Claimed local evidence |
| `pnpm check:monorepo` | PR #165 body: PASS=186 FAIL=0 | Claimed local evidence |
| GitHub Actions | **All recent master runs `failure` with zero steps** (`b099ba9f`, `113c4cc7`, `b5a89813`, `59fee7de`, `dd8f786b`) — runner allocation failure (#54) | **No CI evidence exists on any current head** |
| Physical device | None this phase; `qa/restaurant-mobile-2026-11/MATRIX.md` (untracked, prior session) is a prepared device runbook with all 22 flows `PENDING` | Not verified |

## 4. Open-issue roster (30 open; P0s bold)

**#99** images/KYC store · **#98** rider eligibility gate · **#31** payout beneficiary binding · **#124** supplier store authorization · **#54** CI runner allocation · #53 WS entitlement revocation · #145 support refund concurrency proof · #129 dispatch target-store auth · #121 webhook lease duplicates · #120 push-token ownership · #154 master protection · #122 CI diagnostic decoupling · #92 SDK 58 migration · #131/#128 report role scopes · #126 over-receipt guard · #101 rider rate card · #102 test catalog counting · #97 OTP spend controls · #71 rider readiness phases · #59/#26/#25 REA audits · #32 ops role provisioning · #29/#28 test catalog & demo probe.

## 5. Tooling / gates that hold workspace accounting

- `docs/scripts/check-app-coverage.mjs` + `app-coverage-policy.mjs`: every direct `apps/*` workspace must declare either an enforced coverage floor (`buyer-app` 85, `delivery-app` 90, `ws-gateway` 65, `monolith` 20, eight `*-web` 15) or a written exemption (all 9 mobile apps + `restaurant-web`). Fails on unclassified or stale entries — this is the repo's own "every workspace accounted for" mechanism.
- `pnpm verify` (composition): `build:packages → typecheck → test --coverage → buyer-mobile test:tsx → check:app-coverage → lint → build → check:workspace → check:api-contract → check:hook-order → check:docs`.
- `pnpm test:integration` uses a dedicated disposable `TEST_DATABASE_URL` guarded by `scripts/test-db-guard.ts` (fail-closed).

## 6. Phase 0 acceptance

- [x] Every `apps/*` workspace enumerated and classified (part 1 of acceptance).
- [x] Overlapping PRs identified: #164 superseded by #165; #166 disjoint — see `PR_OVERLAP_MATRIX.md`.
- [x] No code changed in this phase (docs/audit files only).
- [x] Untracked artifacts explained: `qa/` (device runbook), `apps/restaurant-mobile/android/.kotlin/` (exactly what PR #166 ignores).


---

## Superseding note — 2026-11-14

The package-count observation above is retained as a dated Phase 0 finding on its original audit baseline; it is not a statement about the current root guide. On the current `master` snapshot audited for the agent-instruction remediation, root `AGENTS.md` does not hard-code a module-package count and directs readers to current source and `docs/IMPLEMENTATION_STATUS.md`.

For current inventory interpretation, keep these measures separate: 24 `packages/modules/*` directories, 22 distinct module namespaces imported by the monolith, and 19 imported packages with router mounts, as reconciled in the 2026-11-13 implementation-status inventory. Refresh those figures from source before reusing them.
