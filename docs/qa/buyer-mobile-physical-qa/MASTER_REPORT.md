# Faltu Buyer Mobile — Physical-Device QA Master Report

**Status:** Partial / Blocked on backend-dependent flows
**Branch:** master
**Commit SHA:** 1c9a7e9674437972ef51d6897194b16196038b3f
**Device:** Motorola moto g85 5G (serial ZA22347M3M), Android 16 (API 36), arm64-v8a, 1080x2400, density 400
**APK:** apps/buyer-mobile/android/app/build/outputs/apk/debug/app-debug.apk (193 MB, versionCode 1, versionName 0.1.0)
**Metro:** running on localhost:8081 during verification
**Backend:** NOT available (no PostgreSQL/Redis installed or running) — all data/API flows BLOCKED

## Verified (direct evidence)

| Item | Evidence |
|---|---|
| Device identification | `adb devices -l` → `ZA22347M3M device ... model:moto_g85_5G`; props confirmed moto g85 5G / SDK 36 / arm64-v8a / 1080x2400 / 400 dpi |
| TypeScript build (buyer-mobile) | `pnpm run build` (`tsc -p tsconfig.json --noEmit`) exit 0 |
| Unit tests | `pnpm run test` → 409 passed, 2 failed (Node 26 `new URL(..., import.meta.url)` scheme issue in 2 source-reading tests) |
| Android debug APK build | `./gradlew assembleDebug` → BUILD SUCCESSFUL (701 tasks, 59 executed) |
| APK install | `adb install -r` → Success |
| Cold start / JS bundle load | App launched; logcat: `Running "main"`; startup event durationMs 288; no native crash |
| Metro connectivity | `curl localhost:8081/status` → 200; reverse mapping tcp:8081 set |
| ADB reverse | tcp:3000, tcp:3001, tcp:8081 mapped to UsbFfs |
| Manifest permissions | Listed (location, internet, storage, mic, biometric, notifications via Expo) |
| Cleartext traffic | `android:usesCleartextTraffic="true"` (dev-only risk) |
| Backup | `allowBackup="true"` with secure_store backup/extraction rules |

## Blocked / Not tested

- All backend-dependent flows (home data, search, cart, checkout, orders, auth OTP verification) — no PostgreSQL/Redis/monolith running.
- Maestro E2E flows — not run (backend + data fixtures unavailable).
- Performance measurements (cold/warm start p95, scrolling, memory) — only single cold-start sample (288 ms) captured; no sustained session.
- Accessibility/TalkBack, localization runtime, voice recognition — not executed on device.
- Payment integration (Razorpay) — native SDK compiles but no payment flow executed; mock PSP not treated as real.
- Security runtime (token storage, logout cleanup) — static inspection only.

## Static findings (INFERRED)

1. `apiBaseUrl()` falls back to `http://localhost:3000` when `EXPO_PUBLIC_API_URL` unset — production bundle risk if env not set.
2. `usesCleartextTraffic="true"` and legacy storage permissions (`READ/WRITE_EXTERNAL_STORAGE`) present.
3. `allowBackup="true"` with secure store rules — verify rules exclude tokens.
4. 2 vitest source-reading tests fail under Node 26 (environment, not product code).

## Deliverables

See sibling files in this directory. Most are status summaries because backend/device-interaction scope could not be fully executed.