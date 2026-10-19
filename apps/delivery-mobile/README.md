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

Sign-in: **Sign in with phone** (Swiggy Partner-style): 10-digit number → SMS OTP
(`POST /auth/otp/send` + `verify` with `role=rider`; the seeded rider number is
`6666666666` → `+916666666666`, unknown phones create buyers only, so use the seed
number). Dev fallbacks remain: **Dev sign in** mints a seed-rider JWT via
`POST /auth/dev-login` (monolith needs `AUTH_DEV_LOGIN=1`); or mint with
`pnpm mint-token rider` and paste under "Use a rider token instead".

On a physical device over USB the release APK talks to `localhost:3000` via
`adb reverse tcp:3000 tcp:3000` (+3001 for the WS gateway); over Wi-Fi set
`EXPO_PUBLIC_API_URL=http://<your-lan-ip>:3000`. Release APKs need
`android:usesCleartextTraffic="true"` in `android/app/src/main/AndroidManifest.xml`
for http dev hosts (already set).

## Scope

- Auth gate: phone + SMS OTP (Swiggy Partner-style, `/auth/otp/*`, `role=rider`); dev sign-in (`POST /auth/dev-login`) or pasted rider JWT as fallbacks — Firebase Auth is ADR-deferred
- Home: availability (real `GET/POST /dispatch/availability`), active delivery, today's payout
- Offers: live countdown, real `factors` ETA/surge, accept/decline with pending state
- Active delivery: phased next-action, timeline, report-problem reason picker
- Earnings: `GET /payouts/earnings/me` (weekly payout settlement)
- Notifications: deep-link by `data.orderId`
- Location: `expo-location` (real GPS on native, browser geolocation on web)

Not built: maps / turn-by-turn (no coordinates exposed to riders), push (FCM), proof-of-delivery, COD.
See [docs/apps/delivery-app.md](../../docs/apps/delivery-app.md).
