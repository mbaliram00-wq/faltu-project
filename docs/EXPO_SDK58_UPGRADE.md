# Expo SDK 58 migration

**Status:** Partial — SDK 58 migration history and current retained-app verification guide. Exact-head builds and device acceptance are pending.

## Scope

The five retained Expo workspaces target Expo SDK 58 and React Native 0.88.1. Each application declares React 19.3.1 and is subject to the React 19.3.0 pnpm override; resolve and verify the effective React version from a frozen install. The original migration covered nine apps; the list below contains only the five retained apps:

- buyer-mobile
- delivery-mobile
- picker-mobile
- dark-store-mobile
- restaurant-mobile

React and React DOM are not globally overridden. Each mobile workspace has an explicit React 19.3 override; this preserves the correct peer requirements declared by Expo SDK 58 and prevents the root React 18 policy from leaking into native dependency graphs. The shared `web-tokens` package has optional React peers and no nested React/React Native development runtime.

## Native Android projects

All five retained mobile apps have checked-in Android projects. The `expo-system-ui` appearance resource is mirrored into committed native resources (`automatic` for Buyer, `dark` for Delivery and `light` for the other three). Preserve each retained app's application ID, package namespace, signing configuration, permissions, services and Sentry integration. Do not run `expo prebuild --clean` against committed native directories as routine validation; it can overwrite manual configuration.

SDK 58 uses the Gradle 9.4.1 wrapper, current Expo autolinking/version catalogs, Hermes compiler package resolution, Android Gradle Plugin 9 compatibility flags, and mandatory New Architecture. The old `expo.edgeToEdgeEnabled` property was removed. Release minification was deliberately left disabled pending signed release-build and payment smoke tests.

The five retained apps include the SDK 58 `expo-font` and `expo-system-ui` modules. The `expo-system-ui` config plugin is enabled so appearance settings are applied during prebuild. Metro configs use CommonJS extensions so they work with each package's `type: module` declaration.

The Expo Doctor `appConfigFieldsNotSyncedCheck` is disabled intentionally because five native Android directories are committed and maintained as native projects. Native app-config changes must be mirrored to those directories and checked through Expo prebuild/config generation in CI; this is not permission to ignore native config drift.

## Runtime migrations

- Restaurant order alert playback now uses `expo-audio`; `expo-av` was removed in SDK 55. Playback remains foreground-only and must not be treated as a background alert guarantee.
- Buyer notification handling uses banner/list fields rather than the legacy `shouldShowAlert` field.
- Picker Metro configuration pins React/React Native to the app-local installation and enables package exports. Shared `web-tokens` no longer installs its own React/React Native development runtime, avoiding stale duplicate native modules.
- All five retained mobile workspaces use the SDK 58-compatible TypeScript baseline. Buyer and Picker TypeScript configs include the DOM library used by shared API client types.

## Node version floor (verified)

The root `engines.node >= 24.3.0` is set by the toolchain, not by preference. Installed dependency engines (read from this lockfile's node_modules) all exclude Node 24.0–24.2:

- `expo` 58.0.22: `^22.13.0 || ^24.3.0 || ^26.0.0 || >=27.0.0`
- `react-native` 0.88.1 and the Metro suite it ships: `^22.13.0 || ^24.3.0 || >= 26.0.0`

No workspace dependency requires anything newer than 24.3 (`eslint` allows `>=24`). `.npmrc` sets no `engine-strict`, so the declaration records the verified floor rather than enforcing it. CI pins `setup-node` 24 (resolves the latest 24.x, ≥ 24.3); local development verified on 26.7.0. `eas.json` declares no node version — the EAS builder image is selected remotely, so confirm the actual EAS node at the first EAS build (already part of the device/EAS release gate below). Caveat, kept as-is by design: `>=24.3.0` also admits Node 25.x, which Expo/RN/Metro do not support; the true supported set is 24.x ≥ 24.3 and ≥ 26.

## Notification-permission payload handling per app (kept separate)

Three small adapters normalize the same expo-notifications permission payload and each fail-closes unknown shapes, but they return different contracts because their callers need different things:

| App | File | Returns | Why |
| --- | --- | --- | --- |
| Buyer | `src/screens/NotificationSettingsScreen.tsx` | `Notifications.PermissionStatus` enum | Settings UI re-check button/status row |
| Delivery | `src/notificationPermissions.ts` | `{status, granted, canAskAgain}` snapshot | Push registration prompts only when `canAskAgain` is true |
| Restaurant | `src/push.ts` | boolean | Register-for-push only cares granted vs not |

Extracting a shared helper would save ~15 lines while coupling the three apps (delivery does not depend on the package the other two share) for no measurable benefit; the contracts differ, so the adapters stay separate. Delivery's snapshot adapter carries fail-closed Vitest coverage in `apps/delivery-mobile/src/notificationPermissions.test.ts` (granted, granted-only, denied, undetermined, `canAskAgain` true/false, null, non-object and array payloads, unexpected status values).

## Required verification

Run from the repository root after dependency installation:

```sh
pnpm install --frozen-lockfile

for app in buyer-mobile delivery-mobile picker-mobile dark-store-mobile restaurant-mobile; do
  pnpm --filter @faltu/$app exec expo install --check
  pnpm --filter @faltu/$app exec expo export --platform android
  (cd apps/$app && pnpm dlx expo-doctor@latest)
  (cd apps/$app/android && ./gradlew :app:assembleDebug)
done

pnpm verify
```

iOS prebuild/config parity checks, when needed, must run in a disposable worktree. Never use `rm -rf ios` on an active working tree with potentially committed or manually edited native files. See [APP_PORTFOLIO.md](APP_PORTFOLIO.md) for the supported application inventory.

Before production rollout, run EAS development builds and physical-device smoke tests for login, location permission/background location, barcode/camera scanning, notification permission and tap routing, audio alert start/stop, checkout and Razorpay payment, order status transitions, and offline/reconnect recovery. Validate a signed release build before enabling R8/minification.
