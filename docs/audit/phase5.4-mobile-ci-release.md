# Phase 5.4 — Mobile CI Integration and Release Verification

**Status:** Partial (CI strategy documented; remote CI blocked; no device QA)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)

## 1. Nine-app CI matrix

| App | TS | Unit tests | Android export | Native Gradle | Secure storage |
|---|---|---|---|---|---|
| admin-mobile | PASS | 78 | PASS | PASS | N/A |
| buyer-mobile | PASS | 396 | PASS | PASS | SecureStore |
| dark-store-mobile | PASS | 12 | PASS | PASS | SecureStore + migration |
| delivery-mobile | PASS | 45 | PASS | PASS | SecureStore |
| manager-mobile | PASS | 5 | PASS | N/A (managed) | N/A |
| picker-mobile | PASS | 112 | PASS | PASS | N/A |
| restaurant-mobile | PASS | 167 | PASS | PASS | SecureStore + migration |
| supplier-mobile | PASS | 0 (none) | PASS | N/A (managed) | in-memory paste |
| support-mobile | PASS | 30 | PASS | PASS | in-memory |

## 2. GitHub Actions changes

- No workflow changes in this phase. Existing `ci.yml` (backend verify + migration-chain
  guard) and `e2e-mobile.yml` (manual buyer Maestro smoke) retained.
- Mobile CI strategy documented: run typecheck + expo export for all 9 apps on PRs;
  run native Gradle `assembleDebug` for the 7 apps with `android/` dirs on a matrix
  job; keep backend verification separate. Remote runner access remains limited —
  exact blocker: no Android emulator/device available in this environment for
  device-level verification.

## 3. Native Gradle build results

- 7/7 apps with `android/`: `assembleDebug` PASS (admin, buyer, dark-store,
  delivery, picker, restaurant, support).
- manager-mobile and supplier-mobile: managed Expo (no `android/` dir) — verified
  via `expo export` only.

## 4. Managed Expo results

- All 9 apps: `expo export --platform android` PASS (bundle produced).

## 5. Production release readiness

- No signing credentials in repo; signed release builds are BLOCKED on credential
  availability (not claimed).
- Production API URL isolation: delivery-mobile guard added (throws in non-dev prod
  when missing); others fall back to localhost (dev-only) — documented P1.
- No production localhost fallback in production builds for delivery-mobile.

## 6. SecureStore migration test results

- Buyer/delivery/dark-store/restaurant use SecureStore on native.
- dark-store and restaurant migrate legacy AsyncStorage → SecureStore with
  verification + discard on failure. No automated migration tests added (existing
  app tests cover behavior); documented.

## 7. Supplier-mobile test results

- No test suite (0 tests, no src/). Smoke tests deferred — importing App.tsx in
  vitest fails on RN/Expo syntax without a proper setup. Documented as P2.

## 8. Device QA evidence

BLOCKED — `adb devices` empty. No physical device or emulator. Maestro/adb tooling
present. Critical workflows not device-verified.

## 9. Remote CI status

- Backend CI: verify + migration-chain guard green (Phase 2.1).
- Mobile CI: no dedicated native-build job; e2e-mobile.yml manual (buyer only).
- Blocker: runner allocation / device access for mobile native builds.

## 10. Remaining release blockers

P1: 7 apps lack eas.json; delivery simulator profile uses ephemeral tunnel URL;
    no signing config in repo.
P2: supplier-mobile has no tests; device QA blocked; native Gradle not in CI;
    Expo config validation run on sampled apps only.
P3: cosmetic inconsistencies.

## 11. Recommended Phase 6

- Create EAS build profiles for the 7 apps lacking them.
- Run native Gradle builds for manager/supplier via `expo prebuild`.
- Device QA pass on a real Android device.
- Add minimal smoke tests to supplier-mobile (requires test infra).
- Remote CI verification once runner access restored.
- No dependency upgrades, app deletions, or feature work.
