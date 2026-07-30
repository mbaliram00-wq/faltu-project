# Kitchen App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Vite UI shell not bundled yet.

| | |
| --- | --- |
| Package | `@faltu/kitchen-app` |
| Platform | web |
| Role | `kitchen` |
| Phase | 2 |
| Spec | [docs/apps/kitchen-app.md](../../docs/apps/kitchen-app.md) |

## Screens (shell)

- `TicketRail`
- `PrepTimers`
- `Expedite`
- `EightySix`

## Capabilities (Stage 1)

- `orders:list`
- `orders:get`
- `orders:transition`

## Usage

```ts
import { createApp } from '@faltu/kitchen-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/kitchen-app
```
