# Workspace Maturity Matrix (Phase 0 Step 3)

**Date:** 2026-11-06 · discovered on local HEAD `a689f6a2` (branch of PR #165 = `b099ba9f` + 6 fixes)
**Nature:** discovery + manifest truth. This is not proof of production readiness. Deep behavioral audits per app are Phases 1–2.

**Status: Implemented (Phase 0)**

## 1. Inventory

| Class | Workspaces | Count |
|---|---|---|
| Vite web | `admin-web`, `buyer-web`, `dark-store-web`, `manager-web`, `picker-web`, `restaurant-web`, `rider-web`, `supplier-web`, `support-web` | 9 |
| Expo mobile | `admin-mobile`, `buyer-mobile`, `dark-store-mobile`, `delivery-mobile`, `manager-mobile`, `picker-mobile`, `restaurant-mobile`, `supplier-mobile`, `support-mobile` | 9 |
| TS domain shells (no UI) | `buyer-app`, `delivery-app` | 2 |
| Backend | `apps/backend/monolith`, `apps/backend/ws-gateway` | 2 |
| Shared packages | `analytics`, `api-client`, `ai-gateway`, `db`, `types`, `utils` (+ `web-tokens` inside modules) | 6 + 24 modules |
| Untracked QA artifacts | `qa/restaurant-mobile-2026-11/MATRIX.md` (device runbook, 22 flows PENDING) | 1 |

Every Expo app: `expo ~58.0.22`, RN `0.88.1`, React override `19.3.0`. Every web app: Vite + `build/dev?/preview/test` scripts, `@faltu/api-client`, `@faltu/utils`, `@faltu/web-tokens` (except `support-web`/variations noted below).

## 2. Manifest truth + coverage policy (20 rows)

| Workspace | Package | Entry | Test evidence policy | Notable manifest facts |
|---|---|---|---|---|
| buyer-web | `@faltu/buyer-web` | Vite | enforced floor **15%** | only web app with `react`, `react-dom`, `react-router-dom` + `@faltu/buyer-app` |
| admin-web | `@faltu/admin-web` | Vite | **15%** | no React deps declared (peer-installed via `autoInstallPeers`) |
| dark-store-web | `@faltu/dark-store-web` | Vite | **15%** | no React deps declared; real ops console per docs |
| manager-web | `@faltu/manager-web` | Vite | **15%** | no React deps declared |
| picker-web | `@faltu/picker-web` | Vite | **15%** | no React deps declared |
| rider-web | `@faltu/rider-web` | Vite | **15%** | reuses `@faltu/delivery-app` domain shell |
| restaurant-web | `@faltu/restaurant-web` | Vite | **exempt, no floor** | no React deps declared |
| supplier-web | `@faltu/supplier-web` | Vite | **15%** | no React deps declared |
| support-web | `@faltu/support-web` | Vite | **15%** | no React deps declared |
| buyer-mobile | `@faltu/buyer-mobile` | Expo `index.js` + `app.config.ts` | exempt (tsx suite separate) | richest mobile dep set: navigation, maps, razorpay, sentry, secure-store, notifications, updates; `test:tsx` script (the only one, wired into `pnpm verify`) |
| restaurant-mobile | `@faltu/restaurant-mobile` | Expo `index.js` | exempt | audio/clipboard/print/sharing/device/notifications; QAMatrix `qa/` exists |
| delivery-mobile | `@faltu/delivery-mobile` | Expo `index.js` | exempt | location/task-manager (background GPS), image-picker (proof), blur, methods; EAS hooks present; rider logic lives in `delivery-app` |
| dark-store-mobile | `@faltu/dark-store-mobile` | Expo `index.js` | exempt | camera/secure-store |
| picker-mobile | `@faltu/picker-mobile` | Expo `index.js` | exempt | camera; no async-storage |
| admin-mobile | `@faltu/admin-mobile` | Expo `index.js` | exempt | minimal set |
| manager-mobile | `@faltu/manager-mobile` | Expo `index.js` | exempt | minimal set |
| supplier-mobile | `@faltu/supplier-mobile` | Expo `index.js` | exempt | minimal set |
| support-mobile | `@faltu/support-mobile` | Expo `index.js` | exempt | **anomaly: missing `@faltu/utils`, `@faltu/web-tokens`, async-storage, safe-area-context** — Phase 1 check |
| buyer-app | `@faltu/buyer-app` | lib (`build`/`test`) | enforced **85%** | shell consumed by buyer-web + buyer-mobile |
| delivery-app | `@faltu/delivery-app` | lib (`build`/`test`) | enforced **90%** | shell consumed by delivery-mobile + rider-web |

Backend coverage floors: `monolith` 20%, `ws-gateway` 65% (enforced).

## 3. Maturity classification (source status → the four-state ladder)

Evidence sources: `docs/IMPLEMENTATION_STATUS.md` (2026-11-06 addenda) + the audit corpus in `docs/audit/` (rider 2026-10-24, delivery-integrity 2026-10-24, dark-store 2026-10-25, restaurant partner plans, checkout consolidation 2026-10-31). Rule: a merge is not a test; tests can't have run on Actions since #54 blocked runners.

| Workspace | Implemented | Tested | Integrated | Release-ready | Basis / what is missing |
|---|---|---|---|---|---|
| monolith + modules | ✅ spine live | ⚠ local-only (PR #165 evidence) | ✅ role UIs consume it | ❌ (CI, payout, device, security gates open) | P0s #99/#98/#31/#124; CI dead |
| ws-gateway | ✅ | ⚠ integration authored, not executed | ✅ role clients subscribed | ❌ #53 latency/isolation proof | |
| buyer-web | ✅ real UI | floor 15% enforced | ✅ | ❌ | |
| buyer-mobile | ✅ real app | tsx suite + 85% buyer-app floor | ✅ | ❌ device evidence | SDK58 chain awaits device matrix |
| restaurant-mobile | ✅ real console | ⚠ | ✅ | ❌ | `qa/` device runbook 22/22 PENDING |
| delivery-mobile | ✅ source | logic in delivery-app 90% floor | ⚠ | ❌ | GPS/proof/device pending (Phases 1,6) |
| dark-store-web/mobile | ✅ real | ⚠ | ✅ | ❌ | audit 2026-10-25 |
| admin-web, support-web | ✅ (W8 surfaces) | 15% floor | ✅ | ❌ | privileged-actions audit pending (Phase 5) |
| restaurant-web | ✅ thin+ (kitchen tickets, chime) | **exempt** | ⚠ | ❌ | |
| rider-web | ✅ thin | 15% | ⚠ | ❌ | |
| manager/picker/supplier web | ✅ thin | 15% | ⚠ | ❌ | |
| manager/picker/admin/supplier/support mobile | ✅ thin shells | exempt | ❌ | ❌ | Phase 1 must decide shell-by-shell |
| buyer-app / delivery-app | ✅ | 85% / 90% enforced | ✅ (via consumers) | n/a (libs) | |

## 4. Discovered gaps that Phases 1–7 own (issue register seeds)

1. `support-mobile` missing shared tokens/utils deps (anomaly above) — Phase 1.
2. Eight `*-web` apps declare no `react`/`react-dom` (rely on peer auto-install) — verify render truth in Phase 2; do not assume broken.
3. `restaurant-web` has no coverage floor at all (exemption text says "capture a CI artifact first") — but CI is dead, so the ratchet is blocked by #54 — Phase 7.
4. All `*-mobile` except buyer-mobile lack a comparable V8 coverage baseline (documented exemptions) — Phase 7 instrumentation decision.
5. `pnpm verify` omits `check:env-docs` (only `check:monorepo` covers it) — Phase 7 gate repair.
6. Local `master` is stale (`27769b3a`); all future phases branch from `origin/master`/PR #165 de-merged state, never from stale local master.
7. No CI-artifact-backed test execution anywhere on current heads — every "Tested" claim in this file is local-run evidence, explicitly not Weak.
