# Application Dependency Defects (Phase 1)

**Head:** `a689f6a2` · read-only manifest/source audit. Severity: P1-P3. Evidence: (M) package.json/lockfile, (C) code import graph, (G) branch/PR diff.

**Status: Implemented**

---

## D1 · CLOSED (not a defect) — support-mobile "missing shared workspace deps" (Batch 2, 2026-11-07)

- **Correction:** Batch 2 verification showed `apps/support-mobile` does **not** import `@faltu/utils`, `@faltu/web-tokens`, `@react-native-async-storage/async-storage`, or `react-native-safe-area-context` (recursive grep across `apps/support-mobile` returned zero hits for all four). `SafeAreaView` comes from `react-native` core (`App.tsx`). The manifest already declares every direct import. The original P2 claim was an inference from sibling-manifest parity, not from imports — code wins (truth hierarchy, AGENTS.md).
- **Manifest (unchanged):** `@expo/metro-runtime`, `@expo/vector-icons`, `@faltu/api-client`, `expo`, `expo-font`, `expo-status-bar`, `expo-system-ui`, `react`, `react-native`.
- **Evidence:** `docs/audit/SUPPORT_MOBILE_DEPENDENCY_AUDIT_2026-11-07.md` (build/test/Metro/monorepo verify all green).
- **No manifest or lockfile modification required.**

## D2 · P2 (does not block) · 8 web consoles are vanilla-TS by design — document, don't "fix"
- **Files:** `apps/{admin,dark-store,manager,picker,restaurant,rider,supplier,support}-web/package.json`
- **Evidence (M+C):** no `react` anywhere; `main.ts` builds DOM directly; vite configs exist without `@vitejs/plugin-react`. Only **buyer-web** is React (`react`, `react-dom`, `react-router-dom`, `@vitejs/plugin-react ^4.3.4` in devDeps). Phase 0 flagged this as an anomaly — Phase 1 classification: **by design, not a defect**. Cross-correction noted in `WORKSPACE_MATURITY_MATRIX.md` §2.
- **Impact:** none at runtime; record in Phase 2 so "consistent foundations" don't get misread as "make all consoles React".

## D3 · P3 · mock client seam in dark-store-mobile is dead code
- **Files:** `apps/dark-store-mobile/src/mock/mockClient.ts`, `mockData.ts`
- **Evidence (C):** no importer anywhere in the app's source (recursive grep). Bootstraps offer no fallback to mock.
- **Impact:** hygiene/confusion only; any future import could regress to fake data in shop-floor flows.
- **Fix (later batch, verify-first):** delete with a build-indexed search proving zero imports; not in Phase 1 (no deletion allowed).

## D4 · P2 · two Expo apps ship no committed native project
- **Evidence (FS/M):** committed `android/` exists in admin, buyer, dark-store, delivery, picker, restaurant, support mobile. **manager-mobile and supplier-mobile have no android dir** despite `android` scripts and app.json.
- **Impact:** "Android build" cannot even be claimed for those two; their `pnpm android` relies on `expo run:android` prebuild without native check-in — CI (e2e-mobile.yml Expo matrix) silently excludes them or fails equally on all.
- **Fix:** either commit prebuild or mark them intentionally web-first shells with android job exclusion; decide in Phase 6, not Phase 1.

## D5 · P3 · buyer-mobile is the only app with `app.config.ts`
- **Evidence (FS):** others use `app.json`. Equivalent effect today (no `sdk` fields anywhere; SDK transitively set by the `expo` dependency).
- **Impact:** none; note for tooling consistency (`expo-doctor` family runs may warn).

## D6 · P3 · web PREPAID seam (resolved in Batch 3)
- **Evidence (M):** buyer-web now loads `https://checkout.razorpay.com/v1/checkout.js` lazily and opens Razorpay browser checkout when `payment.razorpay` is present; it never calls `confirmPayment` on that path. Mock PSP path (no `razorpay`) still confirms in dev only.
- **Status:** Resolved for browser seam. Sandbox/live payment evidence still pending; do not claim verified payments without keys.

## D7 · P3 · mobile React 19.3 + RN 0.88 + Expo 58 over-constraint chain
- **Evidence (M):** root pnpm overrides pin `react`/`react-dom` 19.3.0 per Expo-app; `expo ~58.0.22` + RN `0.88.1` everywhere.
- **Impact:** consistent today; any SDK58 branch rebase (`chore/expo-sdk-58-upgrade`, 119 c unmerged) must not be merged without re-derivation — supersession check mandatory (G).

## D8 · P2 (release gate, not code defect) · Mock PSP safety audit (PR #167 hardening)

- **Files:** `packages/modules/payment/src/routes.ts:723-732`, `apps/backend/monolith/src/server.ts:1579-1585,1654-1665`, `apps/buyer-web/src/main.ts` (checkout path).
- **Evidence (S):** Monolith creates `razorpayProvider` only when `RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET` are set (server.ts:1579). It passes `disableClientConfirm: !!razorpayProvider` to `createPaymentRoutes` (1665). The confirm route throws `forbidden` when disabled (routes.ts:724-726). In dev (no PSP) the mock confirm path is allowed and is the only way a payment gets marked paid; in prod with a PSP, client confirm returns 403 and confirmation is webhook-only.
- **Finding:** Production cannot falsely confirm a mock payment through this code path. The risk is operational — if production is deployed without RAZORPAY keys, buyer-web PREPAID checkout is broken (no web PSP seam, D6) rather than falsely successful, because the mock confirm would still be allowed but only dev envs are expected to run keyless. Web PREPAID therefore remains a **release gate**, not a silent-success hole.
- **Release gate (recommended):** (a) prod env must set RAZORPAY_KEY_ID/SECRET or document "mobile-first checkout only"; (b) buyer-web needs a Razorpay.js seam or an explicit "mobile app required for card/UPI" UX before PREPAID is advertised on web; (c) keep `disableClientConfirm` defaulting true whenever a provider is configured (already the case — do not flip it).
- **Batch 3 code change:** buyer-web now has a Razorpay browser checkout seam; PAID is shown only after server-confirmed payment status polling. Mock confirm remains dev-only and is gated by `disableClientConfirm` in production.

## Explicitly not defects
- `buyer-app` / `delivery-app` dual consumption (web+mobile) is intentional shared-domain architecture (85%/90% enforced floors).
- `qa/`, `apps/restaurant-mobile/android/.kotlin/` untracked artifacts: runbook + the exact target of PR #166.
- `pnpm-workspace.yaml` triple-glob (apps/*, apps/backend/*, packages/**/*) correctly includes all 20 apps + monolith + ws-gateway (verified by `check:workspace` PASS count in PR #165 evidence).
- D1 (support-mobile "missing deps") — verified not a defect; see `SUPPORT_MOBILE_DEPENDENCY_AUDIT_2026-11-07.md`.
