# Manager App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Vite UI shell not bundled yet.

| | |
| --- | --- |
| Package | `@faltu/manager-app` |
| Platform | web |
| Role | `manager` |
| Phase | 2 |
| Spec | [docs/apps/manager-app.md](../../docs/apps/manager-app.md) |

## Screens (shell)

- `StoreBoard`
- `Staff`
- `SLA`
- `Inventory`
- `Reports`

## Capabilities (Stage 1)

- `orders:list`
- `orders:get`
- `orders:transition`
- `inventory:get`

## Usage

```ts
import { createApp } from '@faltu/manager-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/manager-app
```
