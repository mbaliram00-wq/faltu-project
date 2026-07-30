# App Architecture — Shared Patterns & Conventions

**Last Updated:** 2026-07-25
**Status: Partial**

> **Client packages exist as TypeScript shells** under `apps/*-app` and `apps/ad-platform`, sharing
> [`@faltu/api-client`](../../packages/api-client). Stage 1 API wiring + screen/capability config is live; **Expo / Vite UI
> runtimes are not bundled yet** (ADR-032). Backend remains `apps/backend/monolith` + `ws-gateway`.
>
> Specs under `docs/apps/*` still describe full product UI. Internals: [APP_INTERNALS.md](./APP_INTERNALS.md). HTTP:
> [API.md](../API.md) · live map: [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).


> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

WerOne targets **11 apps** across **mobile** (Expo/React Native) and **web** (React). A shared `@faltu/*` package layer
is intended to provide consistent UI, API, types, and analytics across platforms.

| Platform   | Apps                                                                                        | Framework           | Distribution                                  |
| ---------- | ------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------- |
| **Mobile** | buyer-app, delivery-app, picker-packer-app, partner-app, **rider-onboarding-app** (Phase 2), **supplier-app** (Phase 3) | Expo (React Native) | iOS App Store + Google Play + EAS OTA updates |
| **Web**    | admin-app, manager-app, support-agent-app, kitchen-app, **ad-platform** (Phase 3)            | React (Vite)        | Web deployment + PWA for tablet install       |

**Note:** `restaurant-partner-app` is aliased to `partner-app` in docs (serves all partner types: restaurant,
dark_store, qcom_dark_store, kirana). `dark-store-app` is deprecated (archived) — functionality split into
`picker-packer-app` + `kitchen-app`.

**Build order:** See [ECOSYSTEM_FUTURE_PROOF.md](../ECOSYSTEM_FUTURE_PROOF.md) for phased build plan. Phase 1 (MVP)
builds buyer-app, delivery-app, picker-packer-app + core services. Phase 2 adds the remaining documented apps (including
rider-onboarding-app for rider KYC onboarding). Phase 3 adds supplier-app and ad-platform.

---

## Mobile Tech Stack (Expo/React Native)

| Layer                 | Technology                      | Rationale                                                                |
| --------------------- | ------------------------------- | ------------------------------------------------------------------------ |
| Framework             | Expo (React Native)             | Cross-platform iOS/Android from a single codebase                        |
| Navigation            | React Navigation (stack + tab)  | Industry standard for RN navigation                                      |
| State / Data Fetching | TanStack Query (`@faltu/api-client`) + Zustand | Server-state cache (TanStack Query), local/client state (Zustand), optimistic updates, cache tag invalidation |
| Real-time             | Firestore `onSnapshot`          | Stage 1 — migrating to WebSocket push layer in Stage 2                   |
| Auth                  | Firebase Auth                   | Phone OTP, JWT tokens, RBAC across 9 roles                               |
| Secure Storage        | `expo-secure-store`             | Hardware-backed keystore for auth tokens                                 |
| UI Components         | `@faltu/ui`                     | Shared component library — mobile-optimized variants                     |
| Design Tokens         | `@faltu/ui/theme`               | Palette, typography, spacing — see [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) |
| Crash Reporting       | Sentry (`@sentry/react-native`) | Conditional on `EXPO_PUBLIC_SENTRY_DSN`                                  |

## Web Tech Stack (React)

| Layer                 | Technology                     | Rationale                                                        |
| --------------------- | ------------------------------ | ---------------------------------------------------------------- |
| Framework             | React (Vite + React Router)    | Fast dev server, tree-shaking, no native bridge overhead         |
| State / Data Fetching | TanStack Query (`@faltu/api-client`) + Zustand | Same server-state cache layer as mobile — one interface across platforms |
| Real-time             | WebSocket (native browser API) | No Firestore dependency — direct WebSocket to push layer         |
| Auth                  | BFF session cookie             | API Gateway terminates OAuth; browser holds only HttpOnly cookie |
| UI Components         | `@faltu/ui`                    | Shared component library — web-optimized responsive variants     |
| Design Tokens         | `@faltu/ui/theme`              | Shared tokens, responsive breakpoints                            |
| Crash Reporting       | Sentry (`@sentry/react`)       | Conditional on `SENTRY_DSN`                                      |

---

## Every App Has

### Mobile app structure

```
apps/<app-name>/
  src/
    screens/         # Screen components (1 per route)
    components/      # App-specific components (not in @faltu/ui)
    hooks/           # Custom hooks (app-specific TanStack Query hooks, Zustand stores, etc.)
    navigation/      # Stack/tab navigator config
    providers/       # App-level providers (Auth, QueryClient, Theme)
    utils/           # Formatting, helpers
    types/           # App-specific TypeScript types
  app.json           # Expo config
  .env.example       # App-specific env vars
```

### Web app structure

```
apps/<app-name>/
  src/
    pages/           # Page components (1 per route)
    components/      # App-specific components (not in @faltu/ui)
    hooks/           # Custom hooks (app-specific TanStack Query hooks, Zustand stores, etc.)
    router/          # React Router config
    providers/       # App-level providers (Auth, QueryClient, Theme)
    utils/           # Formatting, helpers
    types/           # App-specific TypeScript types
  vite.config.ts     # Vite config
  index.html         # Entry point
  .env.example       # App-specific env vars
```

---

## Shared Packages

All apps import from these `@faltu/*` packages:

| Package                  | Purpose                                                  | Key Exports                                                   |
| ------------------------ | -------------------------------------------------------- | ------------------------------------------------------------- |
| `@faltu/api-client`      | TanStack Query API client, cache tags, auth middleware   | `apiClient`, `queryClient`, `createAuthInterceptor` |
| `@faltu/ui`              | Shared UI components and theme tokens                    | `WButton`, `WCard`, `WBadge`, `WHeader`, `theme`              |
| `@faltu/types`           | Domain types shared across all apps and services         | `OrderStatus`, `UserRole`, `Product`, `Store`                 |
| `@faltu/firebase-config` | Firebase client SDK initialization                       | `auth`, `firestore`, `firebaseApp`                            |
| `@faltu/testing-utils`   | Test providers and factories                             | `renderWithProviders`, `mockOrder`, `mockProduct`             |

### Component Props & Type Contracts

Component props are defined as TypeScript interfaces in `@faltu/ui/src/{component}/types.ts`. Each component exports its props type (e.g., `WButtonProps`). See individual component stories in Storybook for usage examples. API response shapes are defined in `@faltu/api-client/src/{domain}/types.ts` and mirrored in each app's `src/types/api.ts`.

---

## Data Flow Architecture

### Mobile (Expo/React Native)

```
App Screen
    │
    ▼
TanStack Query hook (@faltu/api-client)  ◄─── Cache (tag-based invalidation)
    │
    ▼
API Gateway (:3000)
    │
    ▼
Backend Service
    │
    ├──→ PostgreSQL (write)
    └──→ Redpanda (event)
              │
              ▼
         Firestore (real-time sync)  ◄─── onSnapshot listener in app
```

### Web (React)

```
Page Component
    │
    ▼
TanStack Query hook (@faltu/api-client)  ◄─── Cache (tag-based invalidation)
    │
    ▼
API Gateway (:3000) — BFF mode (HttpOnly session cookie)
    │
    ▼
Backend Service
    │
    ├──→ PostgreSQL
    └──→ WebSocket push layer (Stage 2)
```

### Data Fetching Rules (ADR-004)

1. All HTTP data fetching goes through TanStack Query via `@faltu/api-client`. No raw `fetch`.
2. **Mobile only:** No raw Firestore reads in UI components — Firestore is consumed via bridged data hooks.
3. **Web only:** Real-time via native WebSocket (browser API) — no Firestore dependency.
4. Cache tags must be correct — missing tags cause stale data (FM-01).
5. Optimistic updates for cart, order placement, and status transitions.

### Real-Time Sync

| Platform | Stage 1                | Stage 2                               |
| -------- | ---------------------- | ------------------------------------- |
| Mobile   | Firestore `onSnapshot` | WebSocket push layer (cross-platform) |
| Web      | Polling (15s interval) | Native WebSocket push layer           |

- Order state changes → TanStack Query cache update
- Rider location → live map
- Reconnect: exponential backoff (1s, 2s, 4s, max 30s)
- Stale indicator: "last seen X ago" vs "connection lost" UI states

### BFF Migration Timing (Mobile Real-Time)

Stage 1: Firebase Firestore `onSnapshot` for real-time updates (mobile only). Web apps use direct WebSocket.

Stage 2 (6–12 months): Migrate mobile to shared WebSocket infrastructure. Both mobile and web use the same `@faltu/websocket` client.

Coexistence: Feature-flag gated via `useRealtime()` hook that returns the active transport. Defaults to Firestore, toggles to WebSocket per user cohort.

Migration complete when >95% of users are on WebSocket with no regressions for 2 weeks.

---

## Authentication

### Auth Flow (Stage 2+)

WerOne uses passkey-first authentication with Firebase Auth as the registration/fallback path. Passkeys are bound to the
parent domain (`faltu.app`) so a single registration works across all subdomains (buyer, partner, delivery, admin,
etc.).

```
                            First Login
                                │
                                ▼
                    ┌───────────────────────┐
                    │  Firebase Auth         │
                    │  (phone OTP / Google / │
                    │   Apple / Email)       │
                    └──────────┬────────────┘
                               │
                               ▼
                    ┌───────────────────────┐
                    │  Passkey Enrollment    │
                    │  Interstitial          │
                    │  "Add a passkey from   │
                    │   this device?"        │
                    │  [Not now] [Set up]    │
                    └──────────┬────────────┘
                          │            │
                     (skip)       (accept)
                          │            │
                          │            ▼
                          │    @simplewebauthn
                          │    navigator.credentials.create()
                          │    → credential stored server-side
                          ▼
                    ┌───────────────────────┐
                    │  Subsequent Logins     │
                    │                        │
                    │  Conditional UI        │
                    │  autofill prompt       │
                    │  → user taps           │
                    │  → biometric           │
                    │  → SimpleWebAuthn      │
                    │    verification        │
                    │  → issue session + JWT │
                    └────────────────────────┘
                              │
                        (fail / no passkey)
                              ▼
                    ┌───────────────────────┐
                    │  Fallback:             │
                    │  Firebase Auth         │
                    └───────────────────────┘
```

**Token management:**

- **Mobile apps (buyer-app, delivery-app, picker-packer-app, partner-app):** JWTs stored in
   `expo-secure-store` (hardware-backed). DPoP private key also in `expo-secure-store`. `@faltu/api-client` interceptor injects
   `Authorization: DPoP <token>` + `DPoP` proof header.
- **Web apps (admin-app, manager-app, support-agent-app, kitchen-app):** API Gateway acts as BFF — tokens never reach
  the browser. Browser holds only an HttpOnly session cookie. All API calls are proxied through the gateway which
  appends the server-side token.
- **DPoP (RFC 9449):** All access tokens are sender-constrained. Every API request includes a DPoP proof JWT signed by a
  client-held private key. A stolen token without the private key is inert.

**Session management:** Session Manager (port :3028) maintains server-side sessions in Redis. Sessions have 24h absolute
lifetime, 30min idle timeout. Users can view and revoke sessions from Security Center.

**Library:** `@simplewebauthn/server` (server ceremonies), `@simplewebauthn/browser` (client ceremonies), `jose` (DPoP
proofs).

**Roles (RBAC):**

| Role            | Apps                           | Access                                                      |
| --------------- | ------------------------------ | ----------------------------------------------------------- |
| `buyer`         | buyer-app                      | Order placement, catalog, cart, tracking                    |
| `rider`         | delivery-app, **rider-onboarding-app** | Dispatch offers, navigation, delivery confirm, onboarding KYC |
| `picker`        | picker-packer-app              | Picklist, barcode scanning, batch picking                   |
| `packer`        | picker-packer-app              | Pack station, quality check, rider handoff                  |
| `kitchen`       | kitchen-app                    | KDS queue, station view, prep timers                        |
| `partner`       | partner-app                    | Menu/catalog management, order acceptance, sales analytics  |
| `support_agent` | support-agent-app              | Ticket queue, refund console, AI-assisted replies           |
| `manager`       | manager-app                    | Multi-store dashboard, team management, inventory oversight |
| `admin`         | admin-app, **ad-platform**     | Fleet telemetry, dispatch override, system config, ads      |
| `supplier`      | **supplier-app** (new)         | Inventory, orders, pricing, settlements for B2B supply      |
| `brand`         | **ad-platform** (new)          | Campaign management, ad spend, ROAS analytics               |

---

## UI Patterns

### Mobile (Expo/React Native)

| Pattern        | Implementation                                                                       | Apps                                               |
| -------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Lists          | `FlashList` v2 (`@shopify/flash-list`) — native view recycling, 5x FPS over FlatList | buyer, delivery, picker-packer, partner |
| Images         | `expo-image` — disk caching, priority loading, reduced memory                        | buyer, delivery, partner                |
| Animations     | `react-native-reanimated` 4.x — UI-thread animations (no JS thread jank)             | buyer, delivery                                    |
| Navigation     | React Navigation native stack                                                        | All mobile                                         |
| Haptics        | `expo-haptics` — Impact (success/light/warning), Selection                           | buyer, delivery                                    |
| Secure storage | `expo-secure-store` — auth tokens, PCI-sensitive data                                | All mobile                                         |

### Web (React)

| Pattern    | Implementation                                                           | Apps                                   |
| ---------- | ------------------------------------------------------------------------ | -------------------------------------- |
| Tables     | `@tanstack/react-table` — virtual scrolling, column resize, sort, filter | admin, manager, support-agent          |
| Charts     | Recharts / D3 — interactive dashboards, time-series, geo maps            | admin, manager                         |
| Forms      | React Hook Form + Zod — type-safe form validation                        | admin, manager, partner web |
| Navigation | React Router (layout routes + nested outlets)                            | All web                                |
| Responsive | CSS Grid + container queries — adapts to desktop and tablet              | All web                                |
| Auth       | BFF session cookie (HttpOnly) — no client-side token storage             | All web                                |

---

## Cross-Cutting Concerns

All 11 apps follow shared frameworks for these cross-cutting concerns:

| Concern         | Document                                                        | Framework                                                    |
| --------------- | --------------------------------------------------------------- | ------------------------------------------------------------ |
| Security        | [SECURITY.md](../SECURITY.md)                                   | Firebase Auth + JWT + RBAC + Zod input validation + TLS 1.3  |
| Crash Reporting | [CRASH_REPORTING.md](../CRASH_REPORTING.md)                     | Sentry (`@sentry/react-native`) — all 11 apps                |
| Analytics       | [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) | `@faltu/analytics` — custom in-house, ScyllaDB-backed      |
| A/B Testing     | [AB_TESTING.md](../AB_TESTING.md)                               | Experiment Service + Feature Flags + SPRT statistical engine |
| UI States (LEE) | [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md)                           | `WSkeleton`, `WErrorState`, `WEmptyState`, `WOfflineBanner`  |

## Env Vars Conventions

### Mobile (Expo/React Native)

All mobile app env vars are prefixed with `EXPO_PUBLIC_` (Expo requirement for client-side exposure):

| Variable                          | Used By            | Purpose                               |
| --------------------------------- | ------------------ | ------------------------------------- |
| `EXPO_PUBLIC_API_URL`             | All mobile         | API Gateway origin                    |
| `EXPO_PUBLIC_SOCKET_URL`          | buyer, delivery    | WebSocket endpoint (Stage 2)          |
| `EXPO_PUBLIC_FIREBASE_PROJECT_ID` | All mobile         | Firebase project for auth + Firestore |
| `EXPO_PUBLIC_USE_MOCK`            | All mobile         | Toggle mock data vs real API          |
| `EXPO_PUBLIC_DEMO_VENDOR_ID`      | partner | Demo mode store/vendor ID             |
| `EXPO_PUBLIC_SENTRY_DSN`          | All mobile         | Sentry crash reporting DSN            |
| `EXPO_PUBLIC_VAPID_KEY`           | buyer              | Web push VAPID key                    |
| `EXPO_PUBLIC_GEMINI_API_KEY`      | buyer              | Gemini AI features                    |

### Web (React)

Web apps use unprefixed env vars (server-rendered BFF):

| Variable        | Used By                       | Purpose                                  |
| --------------- | ----------------------------- | ---------------------------------------- |
| `VITE_API_URL`  | All web                       | API Gateway origin (proxied through BFF) |
| `VITE_WS_URL`   | admin, manager, support-agent | WebSocket endpoint                       |
| `SENTRY_DSN`    | All web                       | Sentry error reporting                   |
| `VITE_USE_MOCK` | All web                       | Toggle mock data vs real API             |

Full reference: [ENV.md](../ENV.md)

---

## Testing

All apps use `@faltu/testing-utils` for test providers:

```typescript
import { renderWithProviders } from '@faltu/testing-utils'

it('renders order list', () => {
  const { getByText } = renderWithProviders(<OrderList />, {
    initialStoreState: { orders: [mockOrder] }
  })
  expect(getByText('Order #123')).toBeTruthy()
})
```

**Rules:**

- Tests use relative paths, not `@/` aliases
- Hand-rolled mocks are banned — use `@faltu/testing-utils` factories
- E2E: `pnpm eco e2e` (services must be running) or `pnpm eco e2e --auto`

---

## Build & Deploy

### Mobile (Expo/React Native)

| Step            | Command                         | Output                 |
| --------------- | ------------------------------- | ---------------------- |
| Development     | `pnpm --filter <app> start`     | Metro bundler on :8081 |
| Type-check      | `pnpm typecheck`                | TypeScript checks      |
| Lint            | `pnpm lint`                     | ESLint                 |
| Test            | `pnpm test`                     | Vitest                 |
| Build (iOS)     | `eas build --platform ios`      | IPA                    |
| Build (Android) | `eas build --platform android`  | APK/AAB                |
| Submit          | `eas submit`                    | App Store / Play Store |

### Web (React)

| Step        | Command                         | Output                          |
| ----------- | ------------------------------- | ------------------------------- |
| Development | `pnpm --filter <app> dev`       | Vite dev server on :5173        |
| Type-check  | `pnpm typecheck`                | TypeScript checks               |
| Lint        | `pnpm lint`                     | ESLint                          |
| Test        | `pnpm test`                     | Vitest                          |
| Build       | `pnpm --filter <app> build`     | `dist/` (static files)          |
| Deploy      | `pnpm eco deploy <app-name>`    | CDN (Cloudflare Pages / Vercel) |
