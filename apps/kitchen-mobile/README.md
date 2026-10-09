# Faltu Kitchen Mobile (Expo)

**Status: Partial** — Expo SDK 54 KDS prep board using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token kitchen

pnpm --filter @faltu/kitchen-mobile start
# or: make kitchen-mobile
```

Device (USB): `adb reverse tcp:8081 tcp:8081 tcp:3000 tcp:3000 tcp:3001 tcp:3001`,
then `ANDROID_SERIAL=<serial> pnpm --filter @faltu/kitchen-mobile android`.
LAN alternative: `EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 EXPO_PUBLIC_WS_URL=ws://<lan-ip>:3001`.

## Scope

- Paste kitchen JWT once — persisted (AsyncStorage), sign out clears it
- Board: accept → start prep → mark ready, NEW-first ordering (`@faltu/utils/kds`)
- Live timers from server `createdAt` / `prepStartedAt` + delay bands (AT RISK / DELAYED / CRITICAL)
- Modifier-safe line detail (tap a card) with live stock hints
- Live updates via ws-gateway (+ 60s reconciliation poll, foreground wake); vibration on new paid orders
- Stock (restock is manager/partner — kitchen role is read-only), Alerts with unread filter + mark all read
- Dark/light theme toggle, a11y labels/roles throughout

Web twin: `apps/kitchen-web` (shares `@faltu/utils/kds`). Full product UX: later phases.
