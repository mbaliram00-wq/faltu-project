# Delivery App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Expo UI shell not bundled yet (ADR-032).

| | |
| --- | --- |
| Package | `@faltu/delivery-app` |
| Platform | mobile |
| Role | `rider` |
| Phase | 1 |
| Spec | [docs/apps/delivery-app.md](../../docs/apps/delivery-app.md) |

## Screens (shell)

- `AvailableJobs`
- `ActiveDelivery`
- `Navigation`
- `Earnings`
- `Profile`

## Capabilities (Stage 1)

- `orders:list`
- `orders:get`
- `orders:transition`

## Usage

```ts
import { createApp } from '@faltu/delivery-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/delivery-app
```
