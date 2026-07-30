# Partner App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Expo UI shell not bundled yet (ADR-032).

| | |
| --- | --- |
| Package | `@faltu/partner-app` |
| Platform | mobile |
| Role | `partner` |
| Phase | 2 |
| Spec | [docs/apps/partner-app.md](../../docs/apps/partner-app.md) |

## Screens (shell)

- `Dashboard`
- `IncomingOrders`
- `MenuStock`
- `Hours`
- `Profile`

## Capabilities (Stage 1)

- `orders:list`
- `orders:get`
- `orders:transition`
- `inventory:get`

## Usage

```ts
import { createApp } from '@faltu/partner-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/partner-app
```
