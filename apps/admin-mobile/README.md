# WerOne Admin Mobile (Expo)

**Status: Partial** — Stage 1 Expo ops shell using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token admin

pnpm --filter @faltu/admin-mobile start
# or: make admin-mobile
```

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/admin-mobile start
```

## Stage 1 scope

- Paste admin JWT
- List/filter all orders · events · cancel · advance → DELIVERED
- List payments · refund CONFIRMED
- Global notifications feed (admin list)

Web twin: `apps/admin-web`. Full product UX: [docs/apps/admin-app.md](../../docs/apps/admin-app.md).
