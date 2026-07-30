# WerOne Delivery Mobile (Expo)

**Status: Partial** — Stage 1 Expo shell for riders using `@faltu/api-client` (not full product UI).

## Run

```bash
# API + seed
make dev
pnpm mint-token rider   # copy JWT

# Mobile
pnpm --filter @faltu/delivery-mobile start
# then press i / a / w for simulator / device / web
```

Set API host for physical devices:

```bash
EXPO_PUBLIC_API_URL=http://<your-lan-ip>:3000 pnpm --filter @faltu/delivery-mobile start
```

## Stage 1 scope

- Paste rider JWT (no OTP yet — Firebase Auth is ADR deferred)
- List store orders (role-scoped)
- Advance: ASSIGNED → PICKED_UP → IN_TRANSIT → DELIVERED
- Fail delivery from IN_TRANSIT

Web twin: `apps/rider-web`. Full product UX (maps, GPS, push): later phases —
[docs/apps/delivery-app.md](../../docs/apps/delivery-app.md).
