# Serviceability and ETA Measurement Plan

**Date:** 2026-11-09
**Status: Partial** — current source baseline and a measurement-first rollout are documented. New telemetry and customer-promise changes are not implemented by this plan.
**Product scope:** grocery / quick-commerce and restaurant delivery only.

## 1. Decision

Do not advertise a universal 10-minute delivery guarantee and do not introduce a predictive model yet. First measure the current deterministic flows by city and fulfilment mode.

Faltu already has:
- pre-order store eligibility based on location, radius and store/city open state;
- checkout-time serviceability enforcement behind the existing flags;
- durable order lifecycle timestamps in append-only \`OrderEvent\` rows;
- post-order \`GET /orders/:id/eta\`;
- rider-position ETA using a fresh GPS fix and a detailed provider that labels \`road\` (Valhalla) versus \`straight-line\` fallback.

Those capabilities are useful baselines, but they do not establish a calibrated, capacity-aware or traffic-aware delivery prediction.

## 2. Current source baseline

### Pre-order eligibility

\`packages/modules/config/src/service.ts::checkServiceability\` uses:
- customer coordinates;
- store coordinates or city anchor;
- haversine distance and configured radius;
- store \`isOpen\` / \`intakeMode\` or city open/close hours;
- configured city \`slaMinutes\` for the serviceability response.

The check does not currently model live picker/kitchen queues, available rider supply, traffic conditions or probabilistic order completion. The Redis GeoHash index narrows store candidates; it does not itself add capacity intelligence.

Checkout has its own enforcement and stock checks in Cart. Keep those server-side revalidations; a Home-screen eligibility response is not an order reservation or a guarantee that stock/capacity will still be available at payment time.

### Post-order ETA

\`packages/modules/order/src/service.ts::getOrderEta\` prefers rider position only when:
- the order is in ASSIGNED, PICKED_UP or IN_TRANSIT;
- both rider fix and buyer drop-off coordinates are available;
- the fix is no more than 10 minutes old;
- an ETA provider is configured.

The monolith wires \`createDetailedEtaProvider\`. It labels a successful Valhalla route answer as \`road\`; when Valhalla is unconfigured or fails, it returns a labelled \`straight-line\` haversine estimate. If the rider fix is absent/stale or drop-off is missing, it returns the status-derived SLA estimate with \`basis=sla\`.

The current customer window is not a learned confidence interval: the rider-position path rounds one travel-time estimate and returns a narrow adjacent-minute window; the SLA path uses deterministic status-based estimates. Do not describe either as a calibrated probability distribution.

### Available lifecycle timestamps

The Order repository writes a timestamped \`OrderEvent\` for each accepted state transition. This supports retrospective stage measurements without creating a second order-state graph.

The following segments can be derived from the ordered event history:

| Segment | Start → end | Interpretation |
|---|---|---|
| Payment to acceptance | PAYMENT_CONFIRMED → STORE_ACCEPTED | Human restaurant acceptance vs dark-store auto-accept |
| Preparation / picking | STORE_ACCEPTED → PACKED | Kitchen preparation vs grocery picking/packing |
| Assignment queue | PACKED → ASSIGNED | Time waiting for rider assignment |
| First mile + pickup wait | ASSIGNED → PICKED_UP | Currently combined; arrival and handoff are not separate |
| Last mile | PICKED_UP → DELIVERED | Rider pickup to delivery |
| End-to-end | PAYMENT_CONFIRMED → DELIVERED | Customer fulfilment cycle |

Do not calculate a segment by subtracting arbitrary first/last timestamps when an order has retries or reopened return paths. Build an ordered transition sequence and isolate each delivery attempt. Exclude or separately report cancelled, returned and refunded orders.

## 3. Metric definitions

Use one canonical definition per metric. Report per city and fulfilment mode first; add store, time-of-day and network cohorts only when data volume can protect privacy and reduce noise.

| Metric | Definition | Reason |
|---|---|---|
| Serviceability rate | Eligible location checks / valid location checks | Market coverage baseline |
| Checkout revalidation reject rate | Checkout requests rejected for store/radius/intake/serviceability after a prior eligible result | Detect eligibility/checkout drift |
| Stock revalidation reject rate | Checkout attempts rejected by stock validation | Distinguish supply failure from serviceability |
| Acceptance latency | PAYMENT_CONFIRMED → STORE_ACCEPTED | Restaurant response; report Mode Q auto-accept separately |
| Prep/pick duration | STORE_ACCEPTED → PACKED | Kitchen/picker performance |
| Assignment latency | PACKED → ASSIGNED | Rider supply and dispatch |
| Assignment-to-pickup duration | ASSIGNED → PICKED_UP | First mile plus pickup wait (combined until a safe arrival signal exists) |
| Last-mile duration | PICKED_UP → DELIVERED | Rider travel after handoff |
| End-to-end duration | PAYMENT_CONFIRMED → DELIVERED | Actual fulfilled-order duration |
| ETA absolute error | \|predicted minutes remaining − actual minutes remaining\| at a recorded prediction time | ETA quality |
| ETA signed error | predicted arrival time − actual arrival time | Early/late bias |
| ETA window coverage | Fraction of observed deliveries arriving inside the displayed ETA window | Customer promise reliability |
| ETA fallback share | Share of ETA responses by \`basis\` and \`mode\` | Explain road vs straight-line vs SLA reliance |
| GPS freshness | Age of rider fix at ETA calculation | Detect stale position estimates |

Always publish sample count and cohort size beside percentiles. Report p50, p90 and p95, plus failure/cancellation rates. A percentile without a denominator is not decision-grade evidence.

## 4. Cohorts that must not be mixed

1. **Grocery / dark store (Mode Q):** paid orders auto-accept; picker/picker-pack flow; stock substitution and physical handoff.
2. **Restaurant (Mode F):** human partner/kitchen acceptance and preparation; menu availability is not a StockSlot quantity.
3. **Rider ETA basis:** rider-position + road, rider-position + straight-line, or SLA fallback.
4. **Delivery attempt:** initial attempt vs re-attempt. Do not allow retries to inflate or hide first-attempt service metrics.
5. **Location confidence:** saved/pinned coordinate quality, serviceable radius, and missing drop-off coordinates. Do not infer precision from an address string.

## 5. Missing signal: rider arrival at store

Current order states include ASSIGNED and PICKED_UP but no canonical ARRIVED_AT_STORE transition. The duration from assignment to pickup therefore combines:
- rider travel from current location to the store;
- time waiting at the store;
- handoff / pickup confirmation delay.

Do not add a new order status for this. Evaluate a separate, auditable dispatch telemetry event only if operations need to split these phases.

A future event could record server-received time, order/assignment identity, store ID, source (validated geofence or explicit operator confirmation), GPS accuracy/fix age, and confidence. Requirements:
- never let a client directly mutate canonical order status;
- reject or flag stale, low-accuracy and implausible fixes;
- prevent repeated events from moving timestamps backwards;
- keep precise location out of analytics aggregates and apply retention/access controls;
- record uncertainty instead of manufacturing an arrival time.

Do not implement geofence thresholds until rider GPS accuracy and actual Bihar store geometry are measured.

## 6. Prediction capture and evaluation

OrderEvent gives actual stage times but does not preserve every historical ETA response shown to a buyer. To calculate ETA error without bias, add privacy-minimized prediction snapshots in a separately reviewed telemetry path.

A prediction snapshot should capture:
- order ID (or a protected pseudonymous reference in analytics);
- prediction timestamp and predicted arrival window;
- basis (\`rider-position\` or \`sla\`);
- mode (\`road\` or \`straight-line\` or null for SLA);
- rider-fix age and distance band (avoid storing raw coordinates in the analytics event);
- city, fulfilment mode and attempt number.

Capture snapshots at controlled lifecycle moments or at a bounded sampling interval; do not emit every mobile poll. Define retention, access and deletion behavior before collection. Use actual DELIVERED timestamp to calculate error retrospectively.

Avoid joining raw rider GPS, buyer address and support evidence into broad analytics tables. Operations that require exact location must use the access-controlled dispatch path.

## 7. Rollout sequence

### Step A — Retrospective baseline (no customer behavior change)

- Build read-only queries over OrderEvent transitions.
- Separate restaurant and grocery/dark-store flows.
- Identify missing/duplicate transition sequences, retries and cancellation exclusions.
- Report city/mode denominators, p50/p90/p95 and failure rates.
- Validate calculations against sampled order histories with PII removed.

### Step B — Shadow ETA evaluation

- Record bounded prediction snapshots for the existing SLA and rider-position paths.
- Report road/straight-line/SLA shares and fix freshness.
- Compare predicted arrival with actual delivery at multiple remaining-time horizons.
- Keep the customer-facing estimate unchanged while measuring.

### Step C — Add missing operational timestamp only if justified

- Measure whether the ASSIGNED→PICKED_UP segment is materially ambiguous to dispatch operations.
- If necessary, implement a separate dispatch telemetry event with source confidence, audit and retention—not a new Order status.
- Add negative tests for stale GPS, spoofed arrival, duplicate/out-of-order events and store reassignment.

### Step D — Deterministic capacity-aware promise

Only after representative data exists, consider a simple, explainable adjustment using available picker/kitchen workload, rider supply, store intake and route estimates. Define stale-signal behavior and fail-safe defaults. Keep pre-order serviceability and post-order ETA as separate decisions.

### Step E — Controlled rollout

- Start in shadow mode for one city and both verticals.
- Require minimum sample sizes and no meaningful regression in cancellation, order completion, customer support contacts or contribution margin.
- Roll out with a feature flag and immediate rollback.
- Do not make ML the first implementation; use it only if a deterministic baseline is inadequate and data governance is in place.

## 8. Guardrails

- The 10-minute figure remains a product target until measured compliance is demonstrated by city and vertical.
- Never silently label straight-line estimates as road travel time.
- A stale GPS fix must not be treated as the rider's current position.
- ETA confidence windows must be empirically calibrated before using probability language.
- Capacity signals must not be fabricated from catalog visibility, stock counts or a cached serviceability index.
- Do not add a new map vendor, ML service, event broker or microservice just to instrument the baseline.
- Protect low-end Android and weak-network behavior: show an explicit fallback and last-updated time instead of a frozen live ETA.

## 8a. Implemented measurement slice (2026-12-07)

`packages/modules/eta/src/baseline.ts` now implements the pure derivation this plan requires:

- canonical stage durations from `OrderEvent` (`PAYMENT_CONFIRMED→STORE_ACCEPTED`, `STORE_ACCEPTED→PACKED`, `PACKED→ASSIGNED`, `ASSIGNED→PICKED_UP`, `PICKED_UP→DELIVERED`, end-to-end);
- first-occurrence semantics for duplicate/retried transitions, and default exclusion of cancelled, failed-delivery, re-attempt and returned orders;
- nearest-rank p50/p90/p95 with an explicit sample count;
- ETA accuracy per fulfilment mode **and** per basis (`road`, `straight-line`, `sla`): signed error, MAE, p90 absolute error, window coverage, stale-fix share and basis mix.

`packages/modules/eta/src/baseline.test.ts` covers retries, exclusions, percentile definition and cohort separation.

This is measurement code only. It does not read production data, persist ETA snapshots, change any customer promise, add telemetry, or implement a rider-arrival signal. A decision-grade baseline still requires an approved, privacy-minimized snapshot pipeline and a guarded data run; none of those ran in this change.

## 9. Owners and acceptance criteria

| Workstream | Owner | Acceptance |
|---|---|---|
| OrderEvent retrospective metrics | Analytics & Experimentation + Order Lifecycle | Reproducible calculations, retries separated, vertical cohorts correct |
| ETA snapshot design | Analytics + Dispatch + Security | Bounded event volume, PII-minimized payload, retention/access approved |
| Rider-arrival signal (conditional) | Dispatch & Routing + QA | Accuracy/freshness validation, duplicate and spoof tests, no new order status |
| Capacity-aware deterministic baseline | Serviceability & Marketplace + Dispatch | Explainable rules, stale-input fallback, measured lift and no fulfilment regression |
| Customer UX | Mobile UX + Localization/Accessibility | Hindi/approved Bihar-language copy, accessible freshness/fallback, low-end Android test |

## 10. References

- [Serviceability implementation and target boundaries](../SERVICEABILITY.md)
- [SLO targets (not measured production SLOs)](../SLA_SLO.md)
- [Config service](../../packages/modules/config/src/service.ts)
- [Cart checkout service](../../packages/modules/cart/src/service.ts)
- [Order ETA and OrderEvent service](../../packages/modules/order/src/service.ts)
- [Order repository](../../packages/modules/order/src/repository.ts)
- [ETA provider implementation](../../packages/modules/eta/src/index.ts)
- [Monolith ETA composition](../../apps/backend/monolith/src/server.ts)
- [Dispatch engineer profile](../../.opencode/agents/dispatch-routing-engineer.md)
- [Serviceability engineer profile](../../.opencode/agents/serviceability-marketplace-engineer.md)
- [Current architecture audit](./architecture-audit-2026-11-09.md)
