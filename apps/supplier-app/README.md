# Supplier App

**Status: Partial** — TypeScript app shell + Stage 1 API wiring. Expo UI shell not bundled yet (ADR-032).

| | |
| --- | --- |
| Package | `@faltu/supplier-app` |
| Platform | mobile |
| Role | `supplier` |
| Phase | 3 |
| Spec | [docs/apps/supplier-app.md](../../docs/apps/supplier-app.md) |

## Screens (shell)

- `Catalog`
- `PurchaseOrders`
- `Shipments`
- `Invoices`
- `Profile`

## Capabilities (Stage 1)

- `health`
- `inventory:get`

## Usage

```ts
import { createApp } from '@faltu/supplier-app';

const app = createApp({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => token,
});

await app.bootstrap(); // GET /health
```

## Test

```bash
pnpm test -- apps/supplier-app
```
