# WerOne Kitchen Mobile (Expo)

**Status: Partial** — Stage 1 Expo prep board using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token kitchen

pnpm --filter @faltu/kitchen-mobile start
# or: make kitchen-mobile
```

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/kitchen-mobile start
```

## Stage 1 scope

- Paste kitchen JWT
- Board: PAYMENT_CONFIRMED → STORE_ACCEPTED → PICKING → PACKED
- Focus open / show all toggle

Web twin: `apps/kitchen-web`. Full product UX: [docs/apps/kitchen-app.md](../../docs/apps/kitchen-app.md).
