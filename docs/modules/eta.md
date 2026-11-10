# ETA Module

**Last Updated:** 2026-11-09  
**Status: Implemented** — ETA provider utility is present; production quality is not measured or calibrated.  
**Package:** `@faltu/modules/eta`  
**Path:** `packages/modules/eta/src/index.ts`

## Responsibility

Provides a travel-time estimate between two coordinates:
- Valhalla `/sources_to_targets` road-network duration when `VALHALLA_URL` is configured and the request succeeds;
- haversine distance converted using a configured/default city speed when Valhalla is absent or fails.

The detailed provider returns both minutes and an explicit mode: `road` or `straight-line`. Never render the straight-line fallback as a road ETA.

## Current customer ETA integration

The monolith wires `createDetailedEtaProvider` into Order's `GET /orders/:id/eta` path. Order uses rider position only for ASSIGNED, PICKED_UP and IN_TRANSIT, when the rider fix is present, the buyer drop-off coordinates are present and the fix is at most 10 minutes old. Otherwise it returns the status-derived SLA estimate.

This is post-order tracking. Pre-order store eligibility is handled separately by `@faltu/modules/config` through `GET /config/serviceability`, which returns the configured city SLA for an eligible store.

## Limitations

- Valhalla road duration is not proof of live traffic ingestion or traffic-aware ETA.
- The rider-position path is not a predictive model of kitchen/picker capacity or future rider assignment.
- The customer ETA window is deterministic, not a statistically calibrated confidence interval.
- Missing or stale rider positions fall back to a status-derived SLA estimate; the response includes its basis/mode so clients should not silently conflate the two.
- No production accuracy, calibration, coverage or latency result is claimed by the presence of this provider.

## Files and tests

- `packages/modules/eta/src/index.ts` — provider contracts, Valhalla call, simple and detailed factories.
- `packages/modules/eta/src/eta.test.ts` — provider parsing, fallback and mode-label unit cases.

These tests are authored source; they have not been executed on the audited current head because GitHub Actions jobs failed before runner allocation.

## References

- [Serviceability contract](../SERVICEABILITY.md)
- [SLO targets (not measured production SLOs)](../SLA_SLO.md)
- [Order ETA service](../../packages/modules/order/src/service.ts)
- [Monolith provider wiring](../../apps/backend/monolith/src/server.ts)
- [Serviceability and ETA measurement plan](../audit/serviceability-eta-measurement-plan-2026-11-09.md)
