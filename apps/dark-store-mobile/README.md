# Faltu Dark Store (Expo)

**Status: Partial** — Expo SDK 54 dark-store ops console using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token partner

pnpm --filter @faltu/dark-store-mobile start
# or: make dark-store-mobile
```

Device (USB): `adb reverse tcp:8081 tcp:8081 tcp:3000 tcp:3000 tcp:3001 tcp:3001`,
then `ANDROID_SERIAL=<serial> pnpm --filter @faltu/dark-store-mobile android`.
LAN alternative: `EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 EXPO_PUBLIC_WS_URL=ws://<lan-ip>:3001`.

## Scope

- Paste partner opaque session token once — persisted in SecureStore with legacy AsyncStorage migration, sign out clears it
- Dashboard: order/revenue/avg KPIs, to-accept / preparing / to-dispatch, stock + rider rollups, quick actions
- Orders: status chips + search, order detail with items, stock hints, server timeline, accept, return completion (admin/support)
- Dispatch: rider loads, queue, per-order Offer + Dispatch, auto-assign
- Inventory: search, low/out badges, restock +10/+50
- Alerts: unread filter, mark one/all; Supply & Settlements status surfaced in Profile (backend-dependent)
- Live updates via ws-gateway (+ 60s reconciliation poll, foreground wake); dark/light theme toggle; a11y labels/roles

Web twin: `apps/dark-store-web` (shares `@faltu/utils/ops`). Full product UX: later phases.
