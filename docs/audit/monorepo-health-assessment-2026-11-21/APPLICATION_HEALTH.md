# Application Health

## Method

Applications were inventoried from `apps/*` package manifests and source file counts. Build evidence comes from a successful `pnpm build` on 2026-11-21. Test evidence comes from a successful unit run excluding `.worktrees` (350 files, 3,686 tests). Native mobile execution, emulator/device QA, and browser accessibility execution were not available in this environment.

## Application inventory

| Application | Type | Source files | Build | Tests | Assessment |
|---|---|---:|---|---|---|
| buyer-mobile | Expo React Native | 222 | Passed (`tsc --noEmit`) | Present | Most complete mobile app; substantial state/API/screen coverage. |
| buyer-web | Vite React | 75 | Passed | Present | Substantial buyer web surface; uses shared api-client and web-tokens. |
| admin-web | Vite | 20 | Passed | Present | Real ops/admin console with recent audit fixes. |
| restaurant-web | Vite | 19 | Passed | Present | Partner console with menu/order surfaces. |
| restaurant-mobile | Expo | 34 | Passed (`tsc --noEmit`) | Present | Partner mobile console. |
| delivery-mobile | Expo | 18 | Passed (`tsc --noEmit`) | Present | Rider mobile app with GPS/background-location logic. |
| picker-mobile | Expo | 30 | Passed (`tsc --noEmit`) | Present | Picker/dark-store mobile surface. |
| dark-store-web | Vite | 6 | Passed | Present | Thin dark-store ops web console. |
| dark-store-mobile | Expo | 12 | Passed (`tsc --noEmit`) | Present | Thin dark-store mobile surface. |
| support-web | Vite | 13 | Passed | Present | Support console. |
| support-mobile | Expo | 11 | Passed (`tsc --noEmit`) | Present | Support mobile shell. |
| manager-web | Vite | 6 | Passed | Present | Thin manager console. |
| manager-mobile | Expo | 2 | Passed (`tsc --noEmit`) | Present | Very thin; appears to be a policy/safety helper rather than full app. |
| supplier-web | Vite | 4 | Passed | Present | Thin supplier console. |
| supplier-mobile | Expo | 2 | Passed (`tsc --noEmit`) | Present | Very thin; helper-focused. |
| admin-mobile | Expo | 29 | Passed (`tsc --noEmit`) | Present | Admin mobile surface. |
| picker-web | Vite | 4 | Passed | Present | Thin picker web console. |
| rider-web | Vite | 4 | Passed | Present | Thin rider web console. |
| buyer-app | TS domain shell | 26 | Passed (`tsc -b`) | Present | API wrapper shell, not a bundled UI. |
| delivery-app | TS domain shell | 44 | Passed (`tsc -b`) | Present | API/logic shell, not a bundled UI. |

## Shared strengths

- All 20 app workspaces build successfully.
- TypeScript strictness is inherited from the base config.
- Many apps have colocated Vitest tests.
- Web apps use shared `@faltu/api-client`, `@faltu/utils`, and `@faltu/web-tokens`.
- Mobile apps use shared RN theme tokens and Expo configuration.

## Shared weaknesses

- Application depth is highly uneven. Some operational apps are only a few files, so their feature completeness cannot be established from static inspection.
- `manager-mobile` and `supplier-mobile` have 2 source files each; they should be treated as helper modules or incomplete app surfaces until proven otherwise.
- Native Android/iOS build and device acceptance were not run.
- Browser accessibility and low-end Android performance were not measured in this audit.
- Several web consoles are intentionally thin and depend on backend routes that may be partial.

## Buyer application

- `buyer-mobile` is the most substantial mobile app (222 files) and includes auth continuation, cart pricing, search, order tracking, location, and notification contexts.
- `buyer-web` is substantial (75 files) and includes checkout, search, order tracking, and preview payable logic.
- Buyer flow is supported by backend order/payment/inventory/cart/catalog modules.
- Evidence of ongoing UX work: buyer mobile tests for a11y labels, cart pricing, restaurant availability, live order strip.

## Restaurant and merchant partner application

- `restaurant-mobile` (34 files) and `restaurant-web` (19 files) implement partner accept/prep/ready, menu availability, and owner hub surfaces according to documentation.
- The dark-store and restaurant surfaces are intentionally distinct; dark-store stores have no stock-slot inventory semantics.
- Partner statements and supply-order tabs may be informational where backend routes are absent.

## Rider application

- `delivery-mobile` (18 files) contains GPS, background location, COD, and delivery-proof logic.
- `rider-web` is only 4 files and is not a full rider console.
- Dispatch assignment and offer lifecycle are backend-driven.

## Dark-store application

- `dark-store-web` (6 files) and `dark-store-mobile` (12 files) are operational consoles.
- Dark-store web includes refresh coalescing and inventory reconciliation handling.
- Store scope is expected to come from JWT only.

## Admin application

- `admin-web` (20 files) is a real ops/admin console with metrics, alerts, and auth.
- `admin-mobile` (29 files) exists but was not device-tested.
- Recent uncommitted changes improve ops metrics degradation and login rendering.

## State management and API integration

- Web apps use React state and fetch-based API clients.
- Mobile apps use Expo/React Native context providers and async storage.
- API integration is generally through `@faltu/api-client` or direct fetch.
- Evidence of idempotency keys in dark-store web mutations.

## Offline and recovery

- Mobile apps include tests for offline/auth continuation and background location.
- Web consoles include refresh coalescing and stale-response handling.
- Full offline behavior was not measured.

## Application health score: 68/100 (provisional)

Rationale: build reliability is strong and buyer surfaces are substantial, but operational app depth is uneven, native/device verification is absent, and some surfaces are thin or helper-only.