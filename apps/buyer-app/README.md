# Buyer domain library

Buyer mobile and buyer web import this TypeScript library for shopping interactions, including cart quantities, reorder suggestions and delivery-time labels. The consuming client configures its own API connection.

## Usage

```ts
import { etaRangeLabel } from '@faltu/buyer-app';

etaRangeLabel({ etaMin: 20, etaMax: 30 }); // '20–30 min'
```

## Verification

Run from the monorepo root.

```bash
pnpm --filter @faltu/buyer-app build
pnpm --filter @faltu/buyer-app test
```
