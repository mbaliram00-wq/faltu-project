# Faltu Buyer Mobile (Expo)

**Status: Partial** — real Expo app (Food + Grocery). Guest Home/Search/Cart; Orders/Profile need an authenticated opaque session.

## Run

```bash
make dev
# monolith needs AUTH_DEV_LOGIN=1 only for the dev-login button
pnpm --filter @faltu/buyer-mobile start
```

On memory-constrained hosts, limit Metro to two workers — `make buyer-mobile`
uses this by default:

```bash
pnpm --filter @faltu/buyer-mobile start:low-memory
```

Sign-in: **phone + SMS OTP** (`POST /auth/otp/send` + `/auth/otp/verify`,
default role `buyer`; unknown numbers auto-create a buyer user). Dev fallback
"Continue as seed buyer (dev)" appears only with `EXPO_PUBLIC_DEV_LOGIN=1` and
`__DEV__`.

Physical device:

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/buyer-mobile start
```

## Live

- Tabs: Home / Search / Cart / Orders / Profile
- Guest browse; checkout/orders/profile → Auth
- Search intent (`under 300`, veg, meal time) — regex, not an LLM
- Cart conflict dialog, sticky cart, paisa prices
- Android: edge-to-edge insets (`useBottomChrome`), keyboard `resize`, rotation unlocked

Not live: voice, chatbot, Live Activities, Firebase Auth, TanStack Query.

Spec vs code: [docs/apps/buyer-app.md](../../docs/apps/buyer-app.md) (aspirational below the status block). Truth: [docs/IMPLEMENTATION_STATUS.md](../../docs/IMPLEMENTATION_STATUS.md).
