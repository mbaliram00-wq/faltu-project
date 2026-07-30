# Admin App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Vite UI shell not bundled yet.

| | |
| --- | --- |
| Package | `@faltu/admin-app` |
| Platform | web |
| Role | `admin` |
| Phase | 2 |
| Spec | [docs/apps/admin-app.md](../../docs/apps/admin-app.md) |

## Screens (shell)

- `OpsDashboard`
- `Orders`
- `Users`
- `Stores`
- `Config`

## Capabilities (Stage 1)

- `orders:list`
- `orders:get`
- `orders:transition`
- `payments:get`
- `inventory:get`

## Usage

```ts
import { createApp } from '@faltu/admin-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/admin-app
```
