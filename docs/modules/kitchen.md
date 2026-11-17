# kitchen Module

**Last Updated:** 2026-10-14
**Status: Deprecated** — no `@faltu/modules/kitchen` package exists on disk.
**Package:** ~~`@faltu/modules/kitchen`~~ · **Mount:** ~~`/kitchen`~~

## Overview

There is **no kitchen module**. This file previously described a prototype
(`packages/modules/kitchen/src/` — routes, service, store) that is not present
in the repository.

Kitchen functionality today is:

- **`apps/restaurant-web`** — the restaurant partner console IS the prep board
  (accept → start prep → mark ready) plus intake pause/resume. Server-anchored
  prep timer and new-order chime live in `apps/restaurant-web/src/main.ts`.
  It calls the shared **order** module's transitions; the `kitchen` session role is
  limited to `STORE_ACCEPTED`, `PICKING`, `PACKED` by `packages/modules/order/src/access.ts`
  (`KITCHEN_TO`). Mode F: a cuisine store (Store.cuisine set) has no StockSlot
  rows, so there is no restock/read path — restock stays on `apps/dark-store-web`
  for grocery dark stores only.
- ~~`apps/kitchen-web`~~ / ~~`apps/kitchen-mobile`~~ — deleted 2026-10-14
  (ETERNAL_SPLIT ecosystem collapse; prep board ported into restaurant-web,
  Mode Q inventory tab NOT ported).
- **Prep timer** — anchored on the server-set `Order.prepStartedAt` (set on the
  first `PICKING` transition), not a device clock. Shared helpers in
  `packages/utils/src/kds.ts`.

## Do not

- Cite a `/kitchen` HTTP mount as live.
- Re-create `@faltu/modules/kitchen` unless a real kitchen domain (stations,
  batch cooking, KDS routing) is being built. Until then, keep kitchen concerns
  as a projection over the order module.
