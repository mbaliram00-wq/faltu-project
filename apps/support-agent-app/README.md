# Support Agent App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Vite UI shell not bundled yet.

| | |
| --- | --- |
| Package | `@faltu/support-agent-app` |
| Platform | web |
| Role | `support` |
| Phase | 2 |
| Spec | [docs/apps/support-agent-app.md](../../docs/apps/support-agent-app.md) |

## Screens (shell)

- `TicketQueue`
- `OrderLookup`
- `RefundAssist`
- `Macros`
- `Profile`

## Capabilities (Stage 1)

- `orders:list`
- `orders:get`
- `payments:get`

## Usage

```ts
import { createApp } from '@faltu/support-agent-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/support-agent-app
```
