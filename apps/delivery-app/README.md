# Rider domain library

Delivery mobile imports this TypeScript library for rider offers, delivery phases, earnings presentation and translated copy. The consuming client configures its own API connection.

## Usage

```ts
import { urgencyBorder } from '@faltu/delivery-app';

urgencyBorder(2); // 'red'
```

## Verification

Run from the monorepo root.

```bash
pnpm --filter @faltu/delivery-app build
pnpm --filter @faltu/delivery-app test
```
