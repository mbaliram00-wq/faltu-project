# WerOne Support Mobile (Expo)

**Status: Partial** — Stage 1 Expo CS shell using `@faltu/api-client`.

## Run

```bash
make dev
pnpm mint-token support

pnpm --filter @faltu/support-mobile start
# or: make support-mobile
```

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/support-mobile start
```

## Stage 1 scope

- Paste support JWT
- Recent orders + lookup by UUID
- Cancel · refund · cancel+refund
- Refund advice + order events
- Global notifications feed (support role)

Web twin: `apps/support-web`. Full product UX: [docs/apps/support-agent-app.md](../../docs/apps/support-agent-app.md).
