# robotics Module

**Last Updated:** 2026-10-04
**Status: Deprecated** — pickpath package removed 2026-09 (08c75df); robotics leg gone with it.
**Package:** no standalone package — robotics leg lives in `@faltu/modules/pickpath` (src/robotics.ts, src/robotics-routes.ts)
**Mount:** `/robotics` (ENABLE_PROTOTYPES-gated, ops/admin only)

## Overview

AMR (autonomous mobile robot) fleet management prototype: robot registry, telemetry health, predictive maintenance, fleet sizing from demand, and capacity-fallback to manual picking. KV-backed (`memAmrKv` / Redis in-memory prototype) — no durable storage.

## HTTP Surface (all ops|admin only, else 403 FORBIDDEN)

| Method | Path | Body | Purpose |
|---|---|---|---|
| POST | `/robots` | `{ id, maxPicksHr }` | Register robot (201) |
| GET | `/robots` | — | List robots |
| POST | `/robots/:id/telemetry` | `{ batteryPct, motorOk, lidarOk }` | Ingest health sample; 404 if unknown id |
| GET | `/robots/:id/maintenance` | — | Predictive maintenance log for one robot |
| GET | `/fleet/status` | — | Fleet summary |
| POST | `/fleet/plan` | `{ ordersPerDay, picksPerOrder, shiftHours }` | Demand → tier + fleet sizing plan |

Validation: 400 BAD_REQUEST on missing/mistyped fields; errors via AppError envelope.

## Domain Logic (robotics.ts)

| Function | Rule |
|---|---|
| `automationTier(ordersPerDay)` | §3.6.6 thresholds: `<300 → manual` (80–100 picks/hr), `<800 → amr` (120–150), `else asrs` (200–400) |
| `requiredFleetSize(...)` | Demand × picks-per-order ÷ shift hours ÷ per-robot rate |
| `capacityRatio(available, required)` | Available vs required %; **`<50% → manual picking fallback`** |
| `AmrFleetService` | Robot CRUD, telemetry ingest, `predictiveMaintenance` (battery/motor/LiDAR health → maintenance log) |

`AmrRobot`: `batteryPct`, `motorOk`, `lidarOk`, `predictive[]`.

## Status

Prototype only — AMR gRPC control plane + Redpanda triggers are ❌ not built (see IMPLEMENTATION_STATUS.md Robotics row). No unit tests (package dir has no colocated tests); not in TEST_CATALOG.

## See Also

- [pickpath.md](./pickpath.md) — parent package (picker path sequencing)
- [docs/IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md) — Robotics row