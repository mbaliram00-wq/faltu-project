# Dispatch Module

**Last Updated:** 2026-07-25  
**Status: Partial** — manual + auto-assign (load + optional distance); no H3/map-match  
**Package:** `@faltu/modules/dispatch` · **Path:** `packages/modules/dispatch`  
**Mount:** `/dispatch` on `@faltu/monolith`

---

## Fit in Stage 1 / Stage 2 lite

Writes `DispatchAssignment` and advances order **PACKED → ASSIGNED** via injected `transitionOrder` (composition root). Full fleet engine: [DISPATCH_ENGINE.md](../DISPATCH_ENGINE.md) (Planned).

## HTTP

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/dispatch/queue` | partner/manager/admin/support/rider | PACKED+ASSIGNED orders (store-scoped for partner/manager) |
| `GET` | `/dispatch/my-assignments` | rider (admin/support + `?riderId`) | Active jobs: ASSIGNED \| PICKED_UP \| IN_TRANSIT |
| `GET` | `/dispatch/loads` | partner/manager/admin/support | Active load + optional `distanceKm` when GPS known |
| `POST` | `/dispatch/location` | rider | GPS ping `{ lat, lng }` → Redis/memory |
| `GET` | `/dispatch/location/:riderId` | rider (self) / ops | One location |
| `GET` | `/dispatch/locations` | ops / rider | Pool (or self) locations |
| `GET` | `/dispatch/assignments/:orderId` | JWT ops | Assignment row |
| `POST` | `/dispatch/assign` | partner/manager/admin/support | Body `{ orderId, riderId? }` — upsert assignment + status |
| `POST` | `/dispatch/auto-assign` | partner/manager/admin/support | FIFO PACKED; score = load×10 + km to store (when GPS known) |

Default `riderId` when omitted: seed rider `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`.

## Cross-module

| Interaction | Stage 2 lite |
| --- | --- |
| Order | Monolith injects `transitionOrder` → `ASSIGNED` |
| Location | Redis `werone:rider:loc:{id}` or memory; store anchor injected |
| Matching | Haversine stub only — no H3 / Valhalla |
