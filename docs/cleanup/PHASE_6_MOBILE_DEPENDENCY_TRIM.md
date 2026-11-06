# Phase 6 — remove unused mobile navigation dependencies

**Date:** 2026-11-05  
**Status (2026-11-06):** Merged to master via PR #142; install/build/CI verification pending  
**Scope:** Remove direct React Native navigation packages from mobile apps with no source consumers.

## Evidence

Repository-wide code searches on the current `master` tree produced these results:

- `react-native-screens` matched only the nine mobile package manifests; no app source, config or test imported it directly or used `enableScreens` / `ScreenContainer`.
- `@react-navigation/native` and the navigator factory calls (`NavigationContainer`, `createBottomTabNavigator`, `createNativeStackNavigator`) have source consumers in `apps/buyer-mobile`.
- `apps/delivery-mobile` declared `@react-navigation/bottom-tabs` and `@react-navigation/native`, but no delivery source file imported them. Its `App.tsx` owns the tab state, tab bar and contextual overlays directly.
- Seven other non-buyer mobile clients have no React Navigation packages or source navigation imports.

## Changes

Removed direct `react-native-screens` from:
- `apps/admin-mobile`
- `apps/dark-store-mobile`
- `apps/delivery-mobile`
- `apps/manager-mobile`
- `apps/picker-mobile`
- `apps/restaurant-mobile`
- `apps/supplier-mobile`
- `apps/support-mobile`

Also removed the unused `@react-navigation/bottom-tabs` and `@react-navigation/native` dependencies from `apps/delivery-mobile`.

Preserved all navigation packages in `apps/buyer-mobile`, where React Navigation is actively used. Kept the package/version snapshots in the shared pnpm lockfile because buyer-mobile still consumes them. Removed only the ten corresponding direct importer entries and synchronized the eight modified manifests.

## Expected impact

- Fewer direct dependencies in eight mobile app workspaces.
- Smaller install graph and no unused navigation package linkage for those apps.
- No app behavior, role, route, authorization, database or backend change.
- No package is globally removed from the lockfile while buyer-mobile still uses it.

No quantified install-size, bundle-size, build-time or runtime savings are claimed. These require install/build measurements.

## Verification required

Run from a real checkout:

```bash
pnpm install --frozen-lockfile
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/delivery-mobile build
pnpm --filter @faltu/admin-mobile build
pnpm --filter @faltu/picker-mobile build
pnpm --filter @faltu/support-mobile build
pnpm --filter @faltu/manager-mobile build
pnpm --filter @faltu/supplier-mobile build
pnpm --filter @faltu/dark-store-mobile build
pnpm --filter @faltu/restaurant-mobile build
```

Then run Expo compatibility checks / Android builds for all affected apps and the repository-wide `pnpm verify`.

These commands have not been executed in this remote GitHub session. The dependency trim is already merged through PR #142, but its install/build claims remain unverified. Current repository Actions runs fail before runner allocation (`runner_id: 0`, no recorded steps), so these failures must not be presented as package/build failures. Run the frozen-lockfile install, all nine app builds, Expo compatibility checks and Android builds from a real checkout before declaring this slice verified.

## Deliberately not changed

- `apps/buyer-mobile` navigation dependencies.
- Role-specific application entry points, navigation behavior or auth boundaries.
- Any app retirement candidate.
- Any backend package or runtime dependency.
