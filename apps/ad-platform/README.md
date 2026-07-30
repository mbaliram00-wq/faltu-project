# Ad Platform

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Vite UI shell not bundled yet.

| | |
| --- | --- |
| Package | `@faltu/ad-platform` |
| Platform | web |
| Role | `advertiser` |
| Phase | 3 |
| Spec | [docs/apps/ad-platform.md](../../docs/apps/ad-platform.md) |

## Screens (shell)

- `Campaigns`
- `Creatives`
- `Billing`
- `Reports`

## Capabilities (Stage 1)

- `health`

## Usage

```ts
import { createApp } from '@faltu/ad-platform';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/ad-platform
```
