# kitchen Module

**Last Updated:** 2026-09-18  
**Status: Deprecated** — no `@faltu/modules/kitchen` package exists on disk.  
**Package:** ~~`@faltu/modules/kitchen`~~ · **Mount:** ~~`/kitchen`~~

## Overview

There is **no kitchen module**. This file previously described a prototype
(`packages/modules/kitchen/src/` — routes, service, store) that is not present
in the repository.

Kitchen functionality today is:

- **`apps/kitchen-web`** — prep board (accept → start prep → mark ready, restock).
  It calls the shared **order** module's transitions; the `kitchen` JWT role is
  limited to `STORE_ACCEPTED`, `PICKING`, `PACKED` by `packages/modules/order/src/access.ts`
  (`KITCHEN_TO`).
- **`apps/kitchen-mobile`** — Expo shell over the same APIs.
- **Prep timer** — anchored on the server-set `Order.prepStartedAt` (set on the
  first `PICKING` transition), not a device clock.

## Do not

- Cite a `/kitchen` HTTP mount as live.
- Re-create `@faltu/modules/kitchen` unless a real kitchen domain (stations,
  batch cooking, KDS routing) is being built. Until then, keep kitchen concerns
  as a projection over the order module.
