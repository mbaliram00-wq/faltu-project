# Phase 5.1 — Mobile Build, Environment and Runtime Verification

**Status:** Partial (env + build verification + smoke tests; device QA blocked)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)

## 1. Nine-app health matrix

| App | tsc | unit tests | .env.example | eas.json | secure token storage |
|---|---|---|---|---|---|
| admin-mobile | PASS | 78 | added | no | N/A (in-memory) |
| buyer-mobile | PASS | 396 | yes | yes | SecureStore |
| dark-store-mobile | PASS | 12 | added | no | SecureStore + legacy migration |
| delivery-mobile | PASS | 45 | added | yes (simulator tunnel URL) | SecureStore |
| manager-mobile | PASS | 5 | added | no | N/A |
| picker-mobile | PASS | 112 | added | no | N/A |
| restaurant-mobile | PASS | 167 | added | no | SecureStore + legacy migration |
| supplier-mobile | PASS | 0 (no suite) | added | no | N/A |
| support-mobile | PASS | 30 (+3 smoke) | added | no | in-memory only |

## 2. Environment configuration changes

- Added `.env.example` to 8 apps (admin, dark-store, delivery, manager, picker,
  restaurant, supplier, support); buyer already had one.
- Phase 5 env-access fixes retained: direct `process.env.EXPO_PUBLIC_*` (no
  optional chaining) in admin/buyer/dark-store/manager/picker/supplier/support;
  `shims.d.ts` `env?` → `env` (required) in 6 apps.
- All 9 apps expose only `EXPO_PUBLIC_API_URL` (and documented optional vars);
  no credentials in `EXPO_PUBLIC_*`.

## 3. EAS configuration and build results

- buyer-mobile `eas.json`: sets `APP_ENV` per profile; `EXPO_PUBLIC_API_URL` must
  be provided via EAS secrets/env (not hardcoded) — documented.
- delivery-mobile `eas.json`: simulator profile hardcodes a trycloudflare tunnel
  URL (dev-only, not production) — flagged, not changed (avoid unrelated config).
- Other 7 apps have no `eas.json` — EAS builds would need profile creation
  before release (P2).
- Expo config validation (`npx expo config --type public`) passes for sampled apps.
- Android exports/builds: not run (no device/emulator toolchain invoked); typecheck
  only. Production build success NOT claimed from TypeScript alone.

## 4. Support-mobile smoke test results

Added `apps/support-mobile/src/smoke.test.ts` (3 tests: API_BASE non-empty &
  well-formed; devLogin surfaces server error). Total support tests: 30, all green.

## 5. Secure-storage audit

- Tokens stored via `expo-secure-store` on native in buyer, delivery, dark-store,
  restaurant (with legacy AsyncStorage → SecureStore migration in dark-store and
  restaurant). In-memory only in support (acceptable for support role).
- No token stored in AsyncStorage as current store; legacy migration removes it.
- No credentials embedded in bundles (grep: none in app code; only .maestro test scripts).
- No token logged in app code.

## 6. Android device evidence

BLOCKED — `adb devices` empty. No physical device connected. Critical workflows
(offline/reconnect/permissions/background location) not device-verified. Maestro/adb
tooling present for future run.

## 7. Files changed (Phase 5.1)

- 8 new `.env.example` files.
- `apps/support-mobile/src/smoke.test.ts` (new).
- (Env-access + shim fixes carried from Phase 5.)

## 8. Remaining findings

P0: none new.
P1: EAS profiles missing for 7 apps; delivery simulator profile uses tunnel URL.
P2: supplier-mobile has no test suite; device QA blocked; Expo config validation
    run on sampled apps only.
P3: cosmetic inconsistencies.

## 9. Production-readiness assessment

Backend + web/typecheck gates green (Phase 4). Mobile typechecks green for all 9
apps; unit tests green where present. Device QA and EAS profile completion
remain before release.

## 10. Recommended next phase

Phase 6 (not started):
- Create EAS build profiles for the 7 apps lacking them.
- Run Android exports on a CI runner / emulator.
- Device QA pass on a real Android device.
- Add minimal smoke tests to supplier-mobile.
- Remote CI verification once runner access restored.
- No dependency upgrades, app deletions, or feature work.
