# WerOne Supplier Mobile (Expo)

**Status: Partial** — Stage 1 Expo restock shell using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token supplier

pnpm --filter @faltu/supplier-mobile start
# or: make supplier-mobile
```

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/supplier-mobile start
```

## Stage 1 scope

- Paste supplier JWT (store-scoped)
- Product search (`?q=`)
- Restock +10 / +50

Web twin: `apps/supplier-web`. Full product UX: [docs/apps/supplier-app.md](../../docs/apps/supplier-app.md).
