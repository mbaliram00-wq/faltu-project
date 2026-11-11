# Phase 5.3 — Android Release Gate and Native Build Verification

**Status:** Partial (native builds green for 7 apps; device QA blocked; CI limited)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)

## 1. Nine-app release matrix

| App | Classification | Android pkg | Native build (Gradle) | TS | Unit tests |
|---|---|---|---|---|---|
| admin-mobile | Internal admin | app.faltu.admin | PASS (assembleDebug) | PASS | 78 |
| buyer-mobile | Production customer | app.faltu.buyer | PASS (assembleDebug) | PASS | 396 |
| dark-store-mobile | Production operational | app.faltu.darkstore | PASS | PASS | 12 |
| delivery-mobile | Production operational (rider) | app.faltu.delivery | PASS | PASS | 45 |
| manager-mobile | Internal admin | app.faltu.manager | N/A (no android dir) | PASS | 5 |
| picker-mobile | Production operational | app.faltu.picker | PASS | PASS | 112 |
| restaurant-mobile | Production operational | app.faltu.restaurant | PASS | PASS | 167 |
| supplier-mobile | Internal/operational | app.faltu.supplier | N/A (no android dir) | PASS | 0 (no suite) |
| support-mobile | Internal operational | app.faltu.support | PASS | PASS | 30 |

## 2. EAS profile matrix

- buyer-mobile: dev/preview/production (APP_ENV per profile; API URL via secrets).
- delivery-mobile: simulator profile only (hardcodes trycloudflare tunnel — dev-only).
- Other 7: no eas.json. Profiles not auto-created (no demonstrated distribution
  requirement beyond dev). P2.

## 3. APK/AAB build results

- Native Gradle `assembleDebug` succeeded for 7 apps with android/ dirs
  (admin, buyer, dark-store, delivery, picker, restaurant, support).
- manager-mobile and supplier-mobile have no `android/` directory (managed Expo;
  would need `expo prebuild` first) — not built natively.
- All 9 apps: `expo export --platform android` succeeded (JS bundle).
- No release/AAB produced (no signing config / credentials in repo).

## 4. Supplier-mobile testing results

- No test suite exists (0 tests). No src/ directory (single App.tsx). Adding smoke
  tests would require a vitest config + src layout — deferred (P2). App typechecks
  clean and Android export succeeds.

## 5. Secure-storage migration evidence

- buyer/delivery/dark-store/restaurant use `expo-secure-store` on native.
- dark-store and restaurant migrate legacy AsyncStorage token → SecureStore with
  verification + discard on failure.
- No token in AsyncStorage as current store; no credentials in bundles.
- support-mobile: in-memory only (acceptable for support role).

## 6. Device testing results

BLOCKED — `adb devices` empty. No physical device or emulator connected. Maestro/adb
tooling present. Critical workflows not device-verified.

## 7. GitHub Actions results

- `ci.yml`: backend verify + migration-chain guard (Phase 2.1). No Android build
  job for the 9 apps.
- `e2e-mobile.yml`: manual workflow_dispatch, buyer-only Maestro smoke on emulator.
- Remote CI for mobile native builds: not configured. Documented as P2.

## 8. Remaining P0/P1/P2/P3 blockers

P0: none.
P1: 7 apps lack eas.json; delivery simulator profile uses ephemeral tunnel URL;
    no production signing config in repo.
P2: supplier-mobile has no tests; device QA blocked; native Gradle builds not run
    for manager/supplier (no android dir); remote CI mobile jobs absent.
P3: cosmetic inconsistencies.

## 9. Updated production-readiness assessment

Backend + web gates green (verify PASS=186). Mobile: typecheck 9/9, Android bundle
export 9/9, native Gradle 7/7 (where android/ exists), unit tests 8/9 (supplier
none). Device QA and CI mobile builds remain before release.

## 10. Recommended next phase

Phase 6 (not started):
- Create EAS build profiles for the 7 apps lacking them.
- Run native Gradle builds for manager/supplier via `expo prebuild`.
- Device QA pass on a real Android device.
- Add minimal smoke tests to supplier-mobile.
- Remote CI verification once runner access restored.
- No dependency upgrades, app deletions, or feature work.
