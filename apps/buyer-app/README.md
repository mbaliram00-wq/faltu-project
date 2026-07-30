# Buyer App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Expo UI shell not bundled yet (ADR-032).

| | |
| --- | --- |
| Package | `@faltu/buyer-app` |
| Platform | mobile |
| Role | `buyer` |
| Phase | 1 |
| Spec | [docs/apps/buyer-app.md](../../docs/apps/buyer-app.md) |

## Screens (shell)

- `Home`
- `Cart`
- `Checkout`
- `OrderTracking`
- `Orders`
- `Profile`

## Capabilities (Stage 1)

- `orders:create`
- `orders:list`
- `orders:get`
- `payments:checkout`
- `payments:confirm`
- `inventory:get`

## Usage

```ts
import { createApp } from '@faltu/buyer-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/buyer-app
```
