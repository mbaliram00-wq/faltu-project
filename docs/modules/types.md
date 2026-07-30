# Types Package

**Last Updated:** 2026-07-25
**Status: Implemented**
**Package:** `@faltu/types` · **Path:** `packages/types`
**Mount:** none

---

## Fit in Stage 1

Shared **TypeScript-only** contracts so order status strings and money helpers stay consistent across packages. No runtime server; build emits `dist/`.

## Public surface

```typescript
// Order lifecycle (used by order module + docs)
export type OrderStatus =
  | 'CREATED' | 'PENDING_PAYMENT' | 'PAYMENT_CONFIRMED' | /* … */ | 'SETTLED';

// Money (ADR-005)
export type Paisa = number; // branded intent — treat as integer paisa
export { fromRupees, toRupees, format } from './paisa.js';

// Misc aliases
export type UUID = string;
export type Timestamp = string;
export type Email = string;
export type Phone = string;
```

Canonical status list must stay in sync with `packages/modules/order/src/state-machine.ts` keys.

## Rules

1. **Do not** store or compute money as float rupees in domain code — convert only at display edges (`toRupees` / `format`).
2. Prefer `OrderStatus` over free `string` when typing orders.
3. Changing `OrderStatus` is a **cross-package** change: state-machine, validators, API.md, OpenAPI enums if any.

## Tests

Paisa helpers covered via package build/consumers; extend `paisa` tests if math changes.

## References

- [ADR-005](../adr/005-paisa-arithmetic.md) · [order.md](./order.md) · [CONTEXT.md](../CONTEXT.md) (ubiquitous language)

## Changelog

| Date | Notes |
| --- | --- |
| 2026-07-25 | Added project-specific types module doc |
