# WerOne Buyer Mobile (Expo)

**Status: Partial** — Stage 1 Expo shell using `@faltu/api-client` (not full product UI).

## Run

```bash
# API + seed
make dev
pnpm mint-token   # copy JWT

# Mobile
pnpm --filter @faltu/buyer-mobile start
# then press i / a / w for simulator / device / web
```

Set API host for physical devices:

```bash
EXPO_PUBLIC_API_URL=http://<your-lan-ip>:3000 pnpm --filter @faltu/buyer-mobile start
```

## Stage 1 scope

- Paste JWT (no OTP yet — Firebase Auth is ADR deferred)
- List stores / products
- Buy 1 → create order + checkout + confirm
- Cart: + Cart / remove / clear / checkout & pay
- Inbox: list order-status notifications + mark read

Full product UX (cart, maps, push): later phases — [docs/apps/buyer-app.md](../../docs/apps/buyer-app.md).
