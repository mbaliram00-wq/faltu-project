# ADR-008: Inclusion of Restaurant Partners (Aggregator Model)

**Status:** Accepted **Date:** 2026-05-02 **Author:** Antigravity

## Context

WerOne's initial model was focused on 10-minute grocery delivery via company-owned dark stores. To expand selection and
GMV, we are pivoting to a hybrid model that includes third-party Partners. This introduces two major challenges:

1. **Loss of Control:** Unlike dark stores, restaurant prep time is variable and not under WerOne's direct operational control.
2. **State Machine Complexity:** The order flow must now accommodate "cooking" (PREPARING) as well as "picking" (PICKING).

## Decision

Expand the `partner-app` to support restaurant fulfillment. Update the `Catalog` service to handle menu
management and the `Order` service state machine to be inclusive of preparation steps.

## Consequences

- **Gain:** Rapidly expanded product selection (food). Increased order frequency. Higher GMV potential.
- **Lose:** 10-minute SLA is harder to defend with 3rd-party kitchens. Increased logistics complexity (prep-time estimation needed in Logistics service).
- **Risk:** Brand dilution if food delivery times exceed the "10-minute promise". Mitigation: strict geofencing (1-2km) for restaurant orders.
