# Faltu Delivery Mobile (Expo)

**Status: Partial** — rider operational app over `@faltu/api-client`; domain logic lives in `@faltu/delivery-app`.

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

## Scope

- Token gate (paste rider JWT; no OTP — Firebase Auth is ADR-deferred)
- Home: availability (real `GET/POST /dispatch/availability`), active delivery, today's payout
- Offers: live countdown, real `factors` ETA/surge, accept/decline with pending state
- Active delivery: phased next-action, timeline, report-problem reason picker
- Earnings: `GET /payouts/earnings/me` (weekly payout settlement)
- Notifications: deep-link by `data.orderId`
- Location: `navigator.geolocation` on Expo web; native shows "unavailable" (no `expo-location` dep)

Not built: maps / turn-by-turn (no coordinates exposed to riders), push (FCM), proof-of-delivery, COD.
See [docs/apps/delivery-app.md](../../docs/apps/delivery-app.md).
