# Mobile Acceptance Report

**Status:** Partial

## Executive summary

Mobile acceptance is **BLOCKED** for device-level UAT. The Android device is connected, but it remained on the lock screen/keyguard throughout the session and Maestro could not interact with the app. Static checks, package builds, TypeScript checks, unit tests and TSX tests passed. No P0/P1 code defect was verified in mobile code. One small accessibility fix was made in buyer-web, not mobile.

## Applications and platforms tested

- Buyer mobile app (`apps/buyer-mobile`, package `@faltu/buyer-mobile`) — Android device `ZA22347M3M` (Moto G85 5G), unit/TSX tests and typecheck only.
- Delivery, picker, dark-store, restaurant, support, admin, manager, supplier mobile apps — typecheck/build only; no device/emulator UAT.
- Dark store, picker, restaurant, support, admin, manager, supplier mobile apps are not installed on the connected device.

## Build and environment information

- Node `v26.7.0`, pnpm `10.33.0`.
- Monolith health: `{"status":"ok","checks":{"database":"ok","redis":"ok"}}` on `:3000`.
- WebSocket gateway health: `{"status":"ok"}` on `:3001`.
- Android device: `ZA22347M3M`, Moto G85 5G, connected via USB, `app.faltu.buyer` installed.
- Device remained locked; `uiautomator` consistently reported the keyguard.

## Test scenarios and results

| Area | Result |
|---|---|
| Fresh install / upgrade | NOT TESTED (device locked) |
| App startup / splash / onboarding | NOT TESTED (device locked) |
| Authentication flows | NOT TESTED (device locked) |
| Buyer workflows | NOT TESTED (device locked) |
| Partner/dark-store/rider workflows | NOT TESTED (device locked / app not installed) |
| Device-level coverage | NOT TESTED (device locked) |
| `pnpm --filter @faltu/buyer-mobile build` | PASS |
| `pnpm --filter @faltu/buyer-mobile test` | PASS (83 files, 615 tests) |
| `pnpm --filter @faltu/buyer-mobile test:tsx` | PASS (16 files, 131 tests) |
| All mobile app typechecks | PASS (9 apps) |
| Maestro buyer smoke flow | BLOCKED (home-search-entry not visible; device locked) |

## Critical defects and severity ranking

No verified mobile code defect.

## Fixes implemented

None in mobile apps.

## Regression results

- Buyer mobile unit + TSX tests: PASS.
- Mobile typechecks: PASS.

## Known limitations and outstanding risks

- Device UAT blocked by lock screen; not a product defect.
- Other mobile apps are not installed on the connected device.
- Maestro flows were not executed.

## Final acceptance recommendation

- Buyer mobile app: **BLOCKED** (device unavailable/unlocked).
- Other mobile apps: **BLOCKED** (no installed build/device UAT).