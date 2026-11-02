# Expo SDK 58 migration notes

## Workspace dependency ownership

All nine mobile apps target Expo SDK 58, React 19.3.0, and React Native 0.88.1. React and React DOM are overridden only for the mobile workspace packages. Web apps keep their own declared React versions.

`@faltu/web-tokens` exports CSS tokens for web and a separate `./rn` hook entry for native apps. React and React Native are optional peer dependencies because only consumers of the native entry point need them; each mobile app supplies its own compatible runtime. The package must not pin a second React or React Native installation.

## Native project policy

The repository currently tracks Android native folders for direct Android Studio/Gradle workflows. SDK 58 validation regenerates every Android project with `expo prebuild --platform android --clean` before native builds. It also generates iOS projects to validate config plugins, but does not commit the iOS output.

Expo Doctor's `appConfigFieldsNotSyncedCheck` reports committed native folders alongside app-config properties even when the CI pipeline regenerates those folders. Only this check is disabled in each app's package metadata. All other Expo Doctor checks remain enabled. If the project later stops tracking Android folders and adopts full Continuous Native Generation, re-enable this check.

## SDK 58-specific compatibility work

- React Native 0.88 requires the New Architecture; no app may opt out.
- The restaurant foreground order ringer uses `expo-audio` instead of `expo-av`.
- Buyer foreground notifications use `shouldShowBanner` and `shouldShowList`, not the deprecated `shouldShowAlert`.
- `expo-system-ui` is installed and configured so each app's `userInterfaceStyle` setting is applied to Android.
- SDK 58's strict React Native TypeScript API and native build compatibility must be verified by app builds, not only by dependency checks.
