# Faltu Delivery Mobile (Expo)

**Status: Partial** — rider operational app over `@faltu/api-client`; domain logic lives in `@faltu/delivery-app`.

## Run

```bash
# API + seed
make dev

# Mobile
pnpm --filter @faltu/delivery-mobile start
# then press i / a / w for simulator / device / web
```

Sign-in: **Dev sign in** mints a seed-rider JWT via `POST /auth/dev-login` (monolith
needs `AUTH_DEV_LOGIN=1`). For a real token: `pnpm mint-token rider`, paste it under
"Use a rider token instead".

Set API host for physical devices:

```bash
EXPO_PUBLIC_API_URL=http://<your-lan-ip>:3000 pnpm --filter @faltu/delivery-mobile start
```

## Scope

- Auth gate: dev sign-in (`POST /auth/dev-login`) or pasted rider JWT; no OTP — Firebase Auth is ADR-deferred
- Home: availability (real `GET/POST /dispatch/availability`), active delivery, today's payout
- Offers: live countdown, real `factors` ETA/surge, accept/decline with pending state
- Active delivery: phased next-action, timeline, report-problem reason picker
- Earnings: `GET /payouts/earnings/me` (weekly payout settlement)
- Notifications: deep-link by `data.orderId`
- Location: `expo-location` (real GPS on native, browser geolocation on web)

Not built: maps / turn-by-turn (no coordinates exposed to riders), push (FCM), proof-of-delivery, COD.
See [docs/apps/delivery-app.md](../../docs/apps/delivery-app.md).
