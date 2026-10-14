# Faltu Buyer Mobile (Expo)

**Status: Partial** — real Expo app (Food + Grocery). Guest Home/Search/Cart; Orders/Profile need JWT.

## Run

```bash
make dev
# monolith needs AUTH_DEV_LOGIN=1 for POST /auth/dev-login
pnpm --filter @faltu/buyer-mobile start
```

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
