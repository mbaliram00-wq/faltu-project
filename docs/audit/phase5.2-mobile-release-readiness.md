# Phase 5.2 — Mobile Release Build Matrix and Runtime Readiness

**Status:** Partial (Android exports green; device QA blocked; EAS profiles partial)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)

## 1. Nine-app release classification

| App | Classification | Android package | Secure token storage |
|---|---|---|---|
| buyer-mobile | Production customer | app.faltu.buyer | SecureStore |
| restaurant-mobile | Production operational | app.faltu.restaurant | SecureStore (+legacy migration) |
| delivery-mobile | Production operational (rider) | app.faltu.delivery | SecureStore |
| dark-store-mobile | Production operational | app.faltu.darkstore | SecureStore (+legacy migration) |
| picker-mobile | Production operational | app.faltu.picker | N/A (no token) |
| admin-mobile | Internal administrative | app.faltu.admin | N/A |
| manager-mobile | Internal administrative | app.faltu.manager | N/A |
| supplier-mobile | Internal/operational | app.faltu.supplier | N/A |
| support-mobile | Internal operational | app.faltu.support | in-memory (support role) |

## 2. EAS profile matrix

- buyer-mobile: has eas.json (dev/preview/production; APP_ENV per profile; API URL via secrets).
- delivery-mobile: has eas.json (simulator only; hardcodes trycloudflare tunnel URL — dev-only).
- Other 7 apps: no eas.json (profiles must be created before release — P2).
- No EAS profiles created in this phase (avoid unjustified config).

## 3. Android build matrix

All 9 apps: `expo export --platform android` → SUCCESS (bundle produced).
All 9 apps: `tsc --noEmit` → PASS. Unit tests green where present.

| App | Android export | TS | Unit tests |
|---|---|---|---|
| admin-mobile | PASS | PASS | 78 |
| buyer-mobile | PASS | PASS | 396 |
| dark-store-mobile | PASS | PASS | 12 |
| delivery-mobile | PASS | PASS | 45 |
| manager-mobile | PASS | PASS | 5 |
| picker-mobile | PASS | PASS | 112 |
| restaurant-mobile | PASS | PASS | 167 |
| supplier-mobile | PASS | PASS | 0 (no suite) |
| support-mobile | PASS | PASS | 30 |

Note: expo export validates bundling, not native Gradle. Native builds not run (no SDK/emulator invocation) — not claimed.

## 4. Delivery tunnel URL findings

- `apps/delivery-mobile/eas.json` simulator profile sets
  `EXPO_PUBLIC_API_URL = https://closure-afford-cooperation-airplane.trycloudflare.com`
  (ephemeral Cloudflare tunnel, dev-only).
- `src/api.ts` previously fell back to `http://localhost:3000` silently in production.
- Remediation: added a production guard (throws when `EXPO_PUBLIC_API_URL` missing in
  a non-dev, non-test build). Dev/test keep the localhost fallback.
- Simulator profile left intact (dev-only); flagged for cleanup before release.

## 5. Secure-storage migration results

- Tokens stored via `expo-secure-store` on native in buyer, delivery, dark-store,
  restaurant (with legacy AsyncStorage → SecureStore migration in dark-store and
  restaurant, including partial-failure discard).
- No token in AsyncStorage as current store; no credentials in bundles.
- support-mobile: in-memory only (support role, acceptable).
- No new auth architecture introduced.

## 6. Device QA evidence

BLOCKED — `adb devices` empty. No physical device or emulator connected. Critical
workflows (offline/reconnect/permissions/background location) not device-verified.
Maestro/adb tooling present for a future run.

## 7. Files changed (Phase 5.2)

- `apps/delivery-mobile/src/api.ts` — production guard for missing API URL.
- `docs/audit/phase5.2-mobile-release-readiness.md` (new).
- `.env.example` files from Phase 5.1 retained.

## 8. Remaining release blockers

P1: 7 apps lack `eas.json`; delivery simulator profile uses ephemeral tunnel URL.
P2: supplier-mobile has no test suite; device QA blocked; Expo config validation
    run on sampled apps; native Gradle builds not executed.
P3: cosmetic inconsistencies.

## 9. Updated mobile production-readiness scorecard

- Typecheck: 9/9 PASS.
- Android bundle export: 9/9 PASS.
- Unit tests: 8/9 (supplier-mobile has none).
- Env docs: 9/9 `.env.example`.
- Secure token storage: 4/4 token-bearing apps use SecureStore.
- Device QA: 0/9 (BLOCKED).
- EAS profiles: 2/9.

## 10. Recommended next phase

Phase 6 (not started):
- Create EAS build profiles for the 7 apps lacking them.
- Run native Gradle builds on a CI runner.
- Device QA pass on a real Android device.
- Add minimal smoke tests to supplier-mobile.
- Remote CI verification once runner access restored.
- No dependency upgrades, app deletions, or feature work.
