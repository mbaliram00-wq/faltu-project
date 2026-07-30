# WerOne Partner Mobile (Expo)

**Status: Partial** — Stage 1 Expo store-ops shell using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token partner

pnpm --filter @faltu/partner-mobile start
# or: make partner-mobile
```

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/partner-mobile start
```

## Stage 1 scope

- Paste partner JWT (includes `storeId`)
- Accept paid orders · assign via `/dispatch/assign` (walks prep → PACKED first)
- Dispatch queue (`GET /dispatch/queue`) + one-tap Dispatch
- Inventory list + restock +10

Web twin: `apps/partner-web`. Full product UX: [docs/apps/partner-app.md](../../docs/apps/partner-app.md).
