# Faltu Connected Android Device Authentication QA

**Status:** Partial — device launch verified; OTP verification blocked by missing SMS provider  
**Date:** 2026-10-28  
**Device:** Motorola moto g85 5G, Android 16, API level 36, ABI arm64-v8a, ~88 GB free storage  
**Selected device serial:** redacted in this report (`ZA22****3M`)

## 1. Repository and Git state

- Repository: `/home/bali/bali/faltu-project`
- Branch: `chore/deep-clean`
- Working tree: pre-existing modified/untracked files preserved. No reset, stash, clean, commit, push or deploy was performed.
- Backend health at test time: `GET /health` returned `{"status":"ok", "checks":{"database":"ok","redis":"ok"}}`.

## 2. Android device connectivity

Commands:

```bash
adb version
adb devices -l
```

Result:

- ADB version: 1.0.41 (platform-tools 37.0.1)
- Connected device: Motorola moto g85 5G, Android 16, API 36, arm64-v8a
- Initial `adb devices -l` showed no authorized device.
- After `adb kill-server` / `adb start-server`, the device appeared as `device`.
- `adb reverse tcp:3000 tcp:3000` and `adb reverse tcp:8081 tcp:8081` were configured for Metro/backend access.

No device identifiers are published beyond the model and Android/API version.

## 3. Build results

| App | Package ID | Type check | Debug APK build | Artifact |
|---|---|---|---|---|
| Buyer | `app.faltu.buyer` | Pass (`pnpm --filter @faltu/buyer-mobile build`) | Pass (`./gradlew assembleDebug`) | `apps/buyer-mobile/android/app/build/outputs/apk/debug/app-debug.apk` |
| Restaurant partner | `app.faltu.restaurant` | Pass | Pass | `apps/restaurant-mobile/android/app/build/outputs/apk/debug/app-debug.apk` |
| Dark store | `app.faltu.partner` | Pass | Pass | `apps/dark-store-mobile/android/app/build/outputs/apk/debug/app-debug.apk` |
| Picker | `app.faltu.picker` | Pass | Not attempted | Not built |
| Rider/delivery | `app.faltu.delivery` | Pass | Not attempted | Not built |
| Admin | `app.faltu.admin` | Pass | Not attempted | Not built |

Commands used:

```bash
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/restaurant-mobile build
pnpm --filter @faltu/dark-store-mobile build
pnpm --filter @faltu/picker-mobile build
pnpm --filter @faltu/delivery-mobile build
pnpm --filter @faltu/admin-mobile build

cd apps/<app>/android && ./gradlew assembleDebug
```

## 4. Install and launch results

| App | Install | Launch | Auth screen observed |
|---|---|---|---|
| Buyer | Success (`adb install -r ...app-debug.apk`) | Success (`am start app.faltu.buyer/.MainActivity`) | Yes — Maestro assertion `Continue` succeeded |
| Restaurant partner | Success | Success after granting notification permission | JS bundle loaded; app reached an authenticated/main state, not a clean pre-auth state because a session was already present |
| Dark store | Success | Success | Yes — Maestro assertion `Continue` succeeded |
| Picker | Not installed | Not run | Not tested |
| Rider/delivery | Not installed | Not run | Not tested |
| Admin | Not installed | Not run | Not tested |

Metro was started per app on port 8081 with `npx expo start --port 8081 --offline`; `adb reverse tcp:8081 tcp:8081` was used.

## 5. Authentication verification

Verified on device:
- Buyer app launches without a native crash and renders the authentication entry point.
- Dark-store app launches without a native crash and renders the authentication entry point.
- Maestro successfully targeted the connected physical device and asserted visible auth controls.

Blocked / not verified:
- OTP send/verify could not be fully exercised because no production or test SMS provider is configured. The backend issues OTPs and logs only a masked phone number; it does not expose the code, so OTP verification cannot be completed without a provider or an explicitly approved test mechanism.
- Invalid/expired/exhausted OTP handling was not executed on the device.
- Resend cooldown, rate limiting, offline recovery, session restoration, logout, wrong-role, and cross-store scenarios were not executed end-to-end on the device.
- Native secure-storage and session cleanup were not directly inspected on the device.

No OTP, token, refresh token, JWT, or full phone number was printed in this report. Development-login bypasses were not used to claim authentication success.

## 6. Sanitized crash / issue notes

- Initial `uiautomator dump` failures were caused by Maestro holding the UiAutomation service, not by an application crash.
- Restaurant app initially presented a notification permission dialog; granting `android.permission.CAMERA`/notification permission allowed it to proceed.
- Restaurant app showed a sync warning (`Network request failed`) in its inspected UI, indicating backend/network access was not fully available in that state.
- No `FATAL EXCEPTION` was observed for buyer or dark-store application packages during the verified launches.

## 7. Severity-ranked findings

P0:
- OTP delivery is not end-to-end testable on a connected device because no SMS provider is configured. OTP verification remains blocked.

P1:
- Restaurant partner app did not present a clean pre-authentication screen during this run due to an existing/restored session and permission flow.
- Dark-store, picker, rider, and admin apps were not installed or exercised beyond type checks/build for dark store.

P2:
- Maestro UI hierarchy depth and coordinate-based interaction made some automated interactions impractical; only assertion-based checks were recorded.

## 8. Remaining blockers

- Configure and verify an SMS/OTP provider or an explicitly approved non-production OTP test mechanism.
- Run full OTP success/failure, resend, cooldown, offline, session-restore, logout, wrong-role, and cross-store scenarios on the device.
- Build and test picker, rider, and admin apps if they are in release scope.
- Verify no secrets or tokens appear in device/backend logs.

## 9. Next action

Use the buyer and dark-store debug builds as the baseline, configure a test OTP path, then rerun Maestro flows for phone validation, OTP verification, invalid/expired OTP, resend cooldown, offline recovery, session restore, and logout. Keep privileged operations blocked until MFA/step-up controls exist.