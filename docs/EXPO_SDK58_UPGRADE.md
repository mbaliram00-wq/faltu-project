# Expo SDK 58 migration

## Scope

All nine Expo workspaces are aligned to Expo SDK 58, React 19.3.0 and React Native 0.88.1:

- buyer-mobile
- delivery-mobile
- picker-mobile
- dark-store-mobile
- restaurant-mobile
- support-mobile
- admin-mobile
- manager-mobile
- supplier-mobile

The root React 18 override remains for non-mobile web workspaces. Each mobile workspace has an explicit React 19.3 override to prevent pnpm from resolving the root React 18 copy into a native bundle.

## Native Android projects

The seven checked-in Android projects remain in source control and were updated in place. Their application IDs, package namespaces, signing configuration, app-specific permissions, service declarations and Sentry integration must be preserved. Do not run `expo prebuild --clean` against these directories as part of routine validation.

SDK 58 uses the Gradle 9.4.1 wrapper, current Expo autolinking/version catalogs, Hermes compiler package resolution, Android Gradle Plugin 9 compatibility flags, and mandatory New Architecture. The old `expo.edgeToEdgeEnabled` property was removed. Release minification was deliberately left disabled pending signed release-build and payment smoke tests.

Manager and Supplier apps are managed Expo projects without committed native folders. Their Metro configs use CommonJS extensions so they work with each package's `type: module` declaration.

## Runtime migrations

- Restaurant order alert playback now uses `expo-audio`; `expo-av` was removed in SDK 55. Playback remains foreground-only and must not be treated as a background alert guarantee.
- Buyer notification handling uses banner/list fields rather than the legacy `shouldShowAlert` field.
- Metro configuration in Picker, Manager and Supplier pins React/React Native to the app-local installation and enables package exports, avoiding a second React Native runtime from workspace package devDependencies.
- Buyer TypeScript includes the DOM library used by shared API client types.

## Required verification

Run from the repository root after dependency installation:

```sh
pnpm install --frozen-lockfile
pnpm exec expo-doctor

for app in buyer-mobile delivery-mobile picker-mobile dark-store-mobile restaurant-mobile support-mobile admin-mobile manager-mobile supplier-mobile; do
  pnpm --filter @faltu/$app exec expo install --check
  pnpm --filter @faltu/$app exec expo export --platform android
done

for app in buyer-mobile delivery-mobile picker-mobile dark-store-mobile restaurant-mobile support-mobile admin-mobile; do
  (cd apps/$app/android && ./gradlew :app:assembleDebug)
done

pnpm verify
```

Before production rollout, run EAS development builds and physical-device smoke tests for login, location permission/background location, barcode/camera scanning, notification permission and tap routing, audio alert start/stop, checkout and Razorpay payment, order status transitions, and offline/reconnect recovery. Validate a signed release build before enabling R8/minification.
