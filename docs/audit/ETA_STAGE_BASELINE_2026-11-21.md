# ETA stage baseline query

**Date:** 2026-11-21  
**Status:** Read-only query authored; not executed against staging or production.  
**Related:** [Measurement plan](./serviceability-eta-measurement-plan-2026-11-09.md) · [Issue #173](https://github.com/mbaliram00-wq/faltu-project/issues/173)

## Purpose

This query derives a retrospective baseline from append-only \`OrderEvent\` transitions. It makes no application, database-schema, customer-facing ETA or production configuration changes.

The output includes sample count and p50/p90/p95 (seconds) for the first observed lifecycle segment by city mapping and fulfilment mode:

| Stage | Definition |
|---|---|
| \`payment_to_store_accepted\` | PAYMENT_CONFIRMED → STORE_ACCEPTED |
| \`store_accepted_to_packed\` | First STORE_ACCEPTED → first PACKED |
| \`packed_to_assigned\` | First PACKED → first ASSIGNED |
| \`assigned_to_picked_up\` | First ASSIGNED → PICKED_UP; first-mile travel and pickup wait remain combined |
| \`first_attempt_last_mile\` | Initial PICKED_UP → IN_TRANSIT attempt until DELIVERED or FAILED_DELIVERY; outcomes are separate |
| \`end_to_end_first_attempt\` | PAYMENT_CONFIRMED → DELIVERED only when the initial delivery attempt succeeds |

The cohort is based on each order's first PAYMENT_CONFIRMED event within the configurable lookback window (default 90 days). The query reads the complete event sequence for cohort orders, orders events deterministically by timestamp plus event ID, and emits one sample per order for the explicitly selected first transition/stage.

## How to run

Run only with an authorised, read-only PostgreSQL role against a sanitised staging copy or approved analytics read replica. Do not use the production primary for an exploratory baseline. The script defaults to a 10-row minimum cohort threshold and suppresses smaller metric/status groups; that is an interim technical floor, not a substitute for a formally approved privacy/small-cell suppression policy.

\`\`\`bash
psql "$READONLY_DATABASE_URL" -v ON_ERROR_STOP=1 -v lookback_days=90 \\
  -f scripts/analytics/eta-stage-baseline.sql
\`\`\`

Change \`lookback_days\` to the required integer window. The SQL begins a read-only transaction, applies a bounded statement timeout and rolls back at the end. It does not select buyer names, addresses, phone numbers, rider IDs, raw coordinates, notes or payment identifiers. Order IDs are used only for internal joins and do not appear in the result.

## Interpretation and limitations

- Mode F is identified by a non-empty \`Store.cuisine\`; Mode Q is the grocery/dark-store path where cuisine is null/blank. Review this mapping if the domain model changes.
- \`Store.citySlug\` is used where present; older unmapped outlets are grouped as \`UNMAPPED_LEGACY\`. Do not infer city from state or free-text addresses.
- The status distribution query exposes current order status alongside whether \`deliveredAt\` was ever set. Cancelled, returned, failed and unsettled orders are not silently treated as completed deliveries.
- The initial last-mile sample explicitly uses \`PICKED_UP → IN_TRANSIT\` and its immediately following exit from IN_TRANSIT. Re-attempt starts (\`RE_ATTEMPT → IN_TRANSIT\`) are excluded from the initial-attempt sample.
- The query measures durable order-state transitions, not every rider dispatch assignment attempt. The current \`OrderEvent\` model does not prove that every internal rider re-assignment is recorded as a separate order transition. Do not infer rider-arrival-at-store from these events.
- A missing segment is omitted, not imputed as zero. Review missing/duplicate and non-monotonic transition sequences separately before using this as a decision baseline.
- p50/p90/p95 without a sufficiently large sample are descriptive only. Always preserve \`sample_count\`, report the time window and city/mode cohort, and suppress small cohorts according to the approved privacy policy.
- This query does **not** calculate ETA prediction error, ETA window coverage, road/straight-line/SLA fallback share or GPS freshness. Those require bounded prediction snapshots; no snapshot telemetry is added here.
- No global ten-minute promise, model change, dispatch rule, map provider or serviceability behavior is introduced.

## Verification

The SQL was reviewed against the current Prisma model fields (\`OrderEvent.orderId/fromStatus/toStatus/createdAt\`, \`Order.storeId/status/deliveredAt\`, \`Store.citySlug/cuisine\`) and the current order state machine. It has **not** been executed against PostgreSQL in this session. Run it first on a disposable, sanitised staging copy and validate a sample of histories with order IDs removed before using its aggregates.
