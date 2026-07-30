# @faltu/api-client

**Status: Partial** — Stage 1 HTTP client (fetch). No React Query / Expo bindings yet.

> Shared client for all WerOne apps against the modular monolith. Contract: [docs/API.md](../../docs/API.md).

## Usage

```ts
import { createApiClient } from '@faltu/api-client';

const api = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => sessionToken,
});

await api.health();
await api.listOrders();
```

## Surface (Stage 1)

| Method | Path |
| --- | --- |
| GET | `/health` |
| GET/POST | `/orders` |
| GET/PATCH | `/orders/:id`, `/orders/:id/status` |
| POST/GET | `/payments/checkout`, `/payments/:id`, `/payments/:id/confirm` |
| GET | `/inventory/:storeId/:productId` |

## Tests

```bash
pnpm test -- packages/api-client
```
