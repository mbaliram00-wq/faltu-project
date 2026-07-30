# WerOne Manager Mobile (Expo)

**Status: Partial** — Stage 1 Expo store-control shell using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token manager

pnpm --filter @faltu/manager-mobile start
# or: make manager-mobile
```

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/manager-mobile start
```

## Stage 1 scope

- Paste manager JWT
- List/filter store orders
- Cancel · events · mark RETURNED after failed delivery
- View stock; restock +10 (manager store-scoped ACL)

Web twin: `apps/manager-web`. Full product UX: [docs/apps/manager-app.md](../../docs/apps/manager-app.md).
