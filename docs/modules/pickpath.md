# pickpath Module

**Last Updated:** 2026-08-19  
**Status: Prototype**  
**Package:** `@faltu/modules/pickpath`
 · **Mount:** `/pickpath`

## Overview

Picker path sequencing (sequenceByZone shelf-adjacent greedy-NN); gated.

## Robotics

AMR fleet leg, same package, separate mount `/robotics` (gated): `AmrFleetService` (robotics.ts) — tier planning, fleet sizing, <50% capacity → manual fallback, predictive maintenance (battery/motor/LiDAR). Routes in robotics-routes.ts. No standalone `@faltu/modules/robotics` package — see IMPLEMENTATION_STATUS.md Robotics row.

## Files

`packages/modules/pickpath/src/` — routes, service, store.
