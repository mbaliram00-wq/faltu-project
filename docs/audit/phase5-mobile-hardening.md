# Phase 5 — Mobile Application Production Hardening (Baseline + Controlled Remediation)

**Status:** Partial (audit + targeted P1 env-config fixes; device QA blocked)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)

## 1. Baseline

- Git: clean of prior phases preserved; 9 mobile apps under `apps/*-mobile`.
- Shared backend: monolith `:3000`, ws-gateway `:3001` (unchanged).
- Android devices: `adb devices` returned empty → **device QA BLOCKED** (not PASSED).

## 2. Apps audited

admin, buyer, dark-store, delivery, manager, picker, restaurant, supplier, support.
All 9 pass `tsc --noEmit` after remediation. Unit tests: admin 78, buyer 396,
dark-store 12, delivery 45, manager 5, picker 112, restaurant 167, supplier 0,
support 27 — all green.

## 3. Findings and remediation

### P0/P1 — environment / localhost (FIXED)

- `support-mobile/src/api.ts` hardcoded `BASE = 'http://localhost:3000'` → now
  `process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000'` (dev fallback), with
  `API_BASE` exported and used by `App.tsx` `devLogin`. Added `DOM` lib +
  corrected `shims.d.ts` (`process.env` required, not optional).
- `buyer-mobile/src/config/apiBaseUrl.ts`, `admin-mobile`, `dark-store-mobile`,
  `manager-mobile`, `picker-mobile`, `supplier-mobile` used optional chaining
  `process.env?.EXPO_PUBLIC_*`, which Expo's build-time transform does NOT inline
  (would silently fall back to localhost in production). Changed to direct member
  access `process.env.EXPO_PUBLIC_*`. Corrected `shims.d.ts` `env?` → `env`
  (required) in admin/dark-store/manager/picker/supplier/support to match
  delivery-mobile's working declaration.

### P2/P3 — coverage & config gaps (DOCUMENTED, not auto-fixed)

- `supplier-mobile` has zero tests (coverage gap).
- `admin-mobile`, `dark-store-mobile`, `manager-mobile`, `supplier-mobile`,
  `support-mobile` have no `.env.example` (buyer-mobile has one). Recommend adding.
- `delivery-mobile/README.md` documents localhost-over-USB workflow; keep as dev-only.
- `support-mobile` is a bare-ish Expo app with no secure token storage beyond
  in-memory (token held in memory by App.tsx) — acceptable for support role but
  no refresh handling; document.
- `buyer-mobile` uses `expo-secure-store` (good); others use async-storage or
  in-memory — inconsistency, but requirements differ; no forced unification.

### Device QA

BLOCKED — no Android device attached (`adb devices` empty). Maestro/adb tooling
present. Critical workflows (offline, reconnect, permissions, background location)
not device-verified. Recommend re-running with a device before release.

### Not performed (out of scope / STOP)

- No Expo SDK upgrades, no dependency changes, no app deletions, no broad refactors.
- No native Android builds attempted (would require device/emulator + signing).
- No new test infrastructure added.

## 4. Verification

- All 9 mobile apps: `tsc --noEmit` PASS.
- All mobile unit suites green (counts above); supplier-mobile has no suite.
- Backend gates unchanged from Phase 4 (verify PASS=186, integration 152/152).

## 5. Git status

No commits/pushes. Changes: env-config hardening in 7 apps + shims/tsconfig
tweaks + support-mobile API_BASE. All prior artifacts preserved.

## 6. Recommended next phase

Phase 6 (not started):
- Add `.env.example` to apps lacking one; wire EAS build profiles to inject
  `EXPO_PUBLIC_API_URL` for non-dev.
- Device QA pass on a real Android device (offline/reconnect/permissions).
- Add minimal smoke tests to supplier-mobile.
- Audit secure-storage consistency for rider/dark-store tokens.
- Remote CI verification once runner access restored.
- No mobile feature work, dependency upgrades, or app deletions.
