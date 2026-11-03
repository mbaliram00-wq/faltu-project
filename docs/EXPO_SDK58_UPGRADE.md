# Expo SDK 58 migration

**Status:** Current — migration and automated verification record.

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

React and React DOM are not globally overridden. Each mobile workspace has an explicit React 19.3 override; this preserves the correct peer requirements declared by Expo SDK 58 and prevents the root React 18 policy from leaking into native dependency graphs. The shared `web-tokens` package has optional React peers and no nested React/React Native development runtime.

## Native Android projects

The seven checked-in Android projects remain in source control and were updated in place. The `expo-system-ui` Android config plugin's `expo_system_ui_user_interface_style` resource is mirrored into each committed `strings.xml` (`automatic` for Buyer, `dark` for Delivery, and `light` for the other five). The deprecated `expo.edgeToEdgeEnabled` Gradle property was removed; `edgeToEdgeEnabled` remains enabled. Manager and Supplier remain managed Expo projects; CI generates their Android projects ephemerally for debug-build verification instead of committing generated native directories. Their application IDs, package namespaces, signing configuration, app-specific permissions, service declarations and Sentry integration must be preserved. Do not run `expo prebuild --clean` against these directories as part of routine validation.

SDK 58 uses the Gradle 9.4.1 wrapper, current Expo autolinking/version catalogs, Hermes compiler package resolution, Android Gradle Plugin 9 compatibility flags, and mandatory New Architecture. The old `expo.edgeToEdgeEnabled` property was removed. Release minification was deliberately left disabled pending signed release-build and payment smoke tests.

All nine apps include the SDK 58 `expo-font` and `expo-system-ui` modules. The `expo-system-ui` config plugin is enabled so appearance settings are applied during prebuild. Metro configs use CommonJS extensions so they work with each package's `type: module` declaration.

The Expo Doctor `appConfigFieldsNotSyncedCheck` is disabled intentionally because seven native Android directories are committed and maintained as native projects. Native app-config changes must be mirrored to those directories and checked through Expo prebuild/config generation in CI; this is not permission to ignore native config drift.

## Runtime migrations

- Restaurant order alert playback now uses `expo-audio`; `expo-av` was removed in SDK 55. Playback remains foreground-only and must not be treated as a background alert guarantee.
- Buyer notification handling uses banner/list fields rather than the legacy `shouldShowAlert` field.
- Metro configuration in Picker, Manager and Supplier pins React/React Native to the app-local installation and enables package exports. Shared `web-tokens` no longer installs its own React/React Native development runtime, avoiding stale duplicate native modules.
- All nine mobile workspaces use TypeScript `~6.0.3`, as required by SDK 58. Buyer, Picker, Manager and Supplier TypeScript configs include the DOM library used by shared API client types.

## Required verification

Run from the repository root after dependency installation:

```sh
pnpm install --frozen-lockfile
pnpm dlx expo-doctor@latest

for app in buyer-mobile delivery-mobile picker-mobile dark-store-mobile restaurant-mobile support-mobile admin-mobile manager-mobile supplier-mobile; do
  pnpm --filter @faltu/$app exec expo install --check
  pnpm --filter @faltu/$app exec expo export --platform android
  (cd apps/$app && pnpm exec expo prebuild --platform ios --no-install && rm -rf ios)
done

for app in buyer-mobile delivery-mobile picker-mobile dark-store-mobile restaurant-mobile support-mobile admin-mobile manager-mobile supplier-mobile; do
  if [ "$app" = manager-mobile ] || [ "$app" = supplier-mobile ]; then
    (cd apps/$app && pnpm exec expo prebuild --platform android --no-install)
  fi
  (cd apps/$app/android && ./gradlew :app:assembleDebug)
done

pnpm verify
```

Before production rollout, run EAS development builds and physical-device smoke tests for login, location permission/background location, barcode/camera scanning, notification permission and tap routing, audio alert start/stop, checkout and Razorpay payment, order status transitions, and offline/reconnect recovery. Validate a signed release build before enabling R8/minification.
