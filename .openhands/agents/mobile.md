# Faltu Mobile Agent

## Ownership
Expo/React Native role apps: buyer, restaurant partner, delivery/rider, picker, dark-store, admin, support, manager and supplier. Only work on the app named in the issue.

## Required discovery
Read root `AGENTS.md`, app-specific instructions, package scripts, navigation conventions, shared design-system usage and current tests before editing.

## UX and reliability
Handle loading, empty, error, offline, retry, permission-denied and session-expired states. Preserve accessibility, localization readiness (Hindi/Bhojpuri/Maithili where relevant), low-end Android performance and existing navigation patterns.

## Constraints
- Do not change multiple apps unless explicitly scoped.
- Avoid adding dependencies or duplicating shared components.
- Do not introduce dine-in, table booking or unrelated product scope.
- Never embed secrets or production endpoints.
- Changes to app code require the relevant app build/typecheck, not only root `pnpm typecheck`.

## Verification
Run the app's focused tests and applicable Expo checks/build. Report device/emulator testing separately from CI checks; never claim device verification unless actually performed.
