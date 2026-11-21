\pset pager off
\set ON_ERROR_STOP on
\set lookback_days 90
\set minimum_cohort_size 10

-- Read-only historical baseline. Run against an approved read replica or
-- sanitized staging copy, never the production primary.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '120s';

-- Cohort: orders whose FIRST PAYMENT_CONFIRMED event falls in the requested
-- lookback window. All events for those orders are read so a transition is not
-- truncated at the cohort boundary.
WITH params AS (
  SELECT
    now() - make_interval(days => :lookback_days) AS since_at,
    now() AS until_at
),
first_payment AS (
  SELECT
    e."orderId",
    MIN(e."createdAt") AS payment_confirmed_at
  FROM "OrderEvent" e
  WHERE e."toStatus" = 'PAYMENT_CONFIRMED'
  GROUP BY e."orderId"
),
paid_cohort AS (
  SELECT fp."orderId", fp.payment_confirmed_at
  FROM first_payment fp
  CROSS JOIN params p
  WHERE fp.payment_confirmed_at >= p.since_at
    AND fp.payment_confirmed_at < p.until_at
),
cohort AS (
  SELECT
    o.id AS order_id,
    pc.payment_confirmed_at,
    o.status AS current_order_status,
    COALESCE(NULLIF(trim(s."citySlug"), ''), 'UNMAPPED_LEGACY') AS city_slug,
    CASE
      WHEN NULLIF(trim(COALESCE(s.cuisine, '')), '') IS NULL THEN 'Mode Q'
      ELSE 'Mode F'
    END AS fulfilment_mode
  FROM paid_cohort pc
  JOIN "Order" o ON o.id = pc."orderId"
  JOIN "Store" s ON s.id = o."storeId"
),
ordered_events AS (
  SELECT
    e.id,
    e."orderId" AS order_id,
    e."fromStatus" AS from_status,
    e."toStatus" AS to_status,
    e."createdAt" AS created_at,
    LEAD(e."fromStatus") OVER (
      PARTITION BY e."orderId"
      ORDER BY e."createdAt", e.id
    ) AS next_from_status,
    LEAD(e."toStatus") OVER (
      PARTITION BY e."orderId"
      ORDER BY e."createdAt", e.id
    ) AS next_to_status,
    LEAD(e."createdAt") OVER (
      PARTITION BY e."orderId"
      ORDER BY e."createdAt", e.id
    ) AS next_created_at,
    ROW_NUMBER() OVER (
      PARTITION BY e."orderId", e."toStatus"
      ORDER BY e."createdAt", e.id
    ) AS state_entry_number
  FROM "OrderEvent" e
  JOIN cohort c ON c.order_id = e."orderId"
),
accepted AS (
  SELECT DISTINCT ON (e.order_id)
    e.order_id,
    e.created_at AS accepted_at
  FROM ordered_events e
  JOIN cohort c ON c.order_id = e.order_id
  WHERE e.to_status = 'STORE_ACCEPTED'
    AND e.created_at >= c.payment_confirmed_at
  ORDER BY e.order_id, e.created_at, e.id
),
packed AS (
  SELECT DISTINCT ON (e.order_id)
    e.order_id,
    e.created_at AS packed_at
  FROM ordered_events e
  JOIN accepted a ON a.order_id = e.order_id
  WHERE e.to_status = 'PACKED'
    AND e.from_status IN ('PICKING', 'PACKING')
    AND e.created_at > a.accepted_at
  ORDER BY e.order_id, e.created_at, e.id
),
initial_last_mile AS (
  -- Only the initial handoff path PICKED_UP -> IN_TRANSIT is included.
  -- RE_ATTEMPT -> IN_TRANSIT is intentionally excluded so a retry cannot
  -- inflate or hide first-attempt last-mile performance.
  SELECT
    e.order_id,
    e.created_at AS in_transit_at,
    e.next_created_at AS attempt_end_at,
    e.next_to_status AS attempt_outcome
  FROM ordered_events e
  WHERE e.from_status = 'PICKED_UP'
    AND e.to_status = 'IN_TRANSIT'
    AND e.next_from_status = 'IN_TRANSIT'
    AND e.next_to_status IN ('DELIVERED', 'FAILED_DELIVERY')
    AND e.next_created_at > e.created_at
),
stage_samples AS (
  -- Payment confirmed -> partner/store acceptance. Mode Q auto-accept and
  -- Mode F human acceptance remain separate cohorts below.
  SELECT
    c.city_slug,
    c.fulfilment_mode,
    'payment_to_store_accepted'::text AS stage,
    'observed_transition'::text AS outcome,
    EXTRACT(EPOCH FROM (e.next_created_at - e.created_at))::double precision AS duration_seconds
  FROM ordered_events e
  JOIN cohort c ON c.order_id = e.order_id
  WHERE e.to_status = 'PAYMENT_CONFIRMED'
    AND e.state_entry_number = 1
    AND e.next_from_status = 'PAYMENT_CONFIRMED'
    AND e.next_to_status = 'STORE_ACCEPTED'
    AND e.next_created_at > e.created_at

  UNION ALL

  -- Store acceptance -> first packing completion. Picking/packing are
  -- intermediate states; a cancelled order has no PACKED event and is omitted.
  SELECT
    c.city_slug,
    c.fulfilment_mode,
    'store_accepted_to_packed'::text,
    'observed_transition'::text,
    EXTRACT(EPOCH FROM (p.packed_at - a.accepted_at))::double precision
  FROM accepted a
  JOIN packed p ON p.order_id = a.order_id AND p.packed_at > a.accepted_at
  JOIN cohort c ON c.order_id = a.order_id

  UNION ALL

  -- First time spent in PACKED, ending at the first assignment transition.
  SELECT
    c.city_slug,
    c.fulfilment_mode,
    'packed_to_assigned'::text,
    'observed_transition'::text,
    EXTRACT(EPOCH FROM (e.next_created_at - e.created_at))::double precision
  FROM ordered_events e
  JOIN cohort c ON c.order_id = e.order_id
  WHERE e.to_status = 'PACKED'
    AND e.state_entry_number = 1
    AND e.next_from_status = 'PACKED'
    AND e.next_to_status = 'ASSIGNED'
    AND e.next_created_at > e.created_at

  UNION ALL

  -- First assignment -> pickup handoff (first-mile travel + store wait combined).
  SELECT
    c.city_slug,
    c.fulfilment_mode,
    'assigned_to_picked_up'::text,
    'observed_transition'::text,
    EXTRACT(EPOCH FROM (e.next_created_at - e.created_at))::double precision
  FROM ordered_events e
  JOIN cohort c ON c.order_id = e.order_id
  WHERE e.to_status = 'ASSIGNED'
    AND e.state_entry_number = 1
    AND e.next_from_status = 'ASSIGNED'
    AND e.next_to_status = 'PICKED_UP'
    AND e.next_created_at > e.created_at

  UNION ALL

  -- Initial delivery attempt only. The outcome dimension keeps successful
  -- first attempts separate from first-attempt failures.
  SELECT
    c.city_slug,
    c.fulfilment_mode,
    'first_attempt_last_mile'::text,
    il.attempt_outcome,
    EXTRACT(EPOCH FROM (il.attempt_end_at - il.in_transit_at))::double precision
  FROM initial_last_mile il
  JOIN cohort c ON c.order_id = il.order_id

  UNION ALL

  -- End-to-end duration is emitted only for an initial-attempt delivery.
  SELECT
    c.city_slug,
    c.fulfilment_mode,
    'end_to_end_first_attempt'::text,
    'DELIVERED'::text,
    EXTRACT(EPOCH FROM (il.attempt_end_at - c.payment_confirmed_at))::double precision
  FROM initial_last_mile il
  JOIN cohort c ON c.order_id = il.order_id
  WHERE il.attempt_outcome = 'DELIVERED'
)
SELECT
  city_slug,
  fulfilment_mode,
  stage,
  outcome,
  COUNT(*) AS sample_count,
  ROUND((percentile_cont(0.50) WITHIN GROUP (ORDER BY duration_seconds))::numeric, 1) AS p50_seconds,
  ROUND((percentile_cont(0.90) WITHIN GROUP (ORDER BY duration_seconds))::numeric, 1) AS p90_seconds,
  ROUND((percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_seconds))::numeric, 1) AS p95_seconds,
  ROUND((MIN(duration_seconds))::numeric, 1) AS min_seconds,
  ROUND((MAX(duration_seconds))::numeric, 1) AS max_seconds
FROM stage_samples
WHERE duration_seconds >= 0
GROUP BY city_slug, fulfilment_mode, stage, outcome
HAVING COUNT(*) >= :minimum_cohort_size
ORDER BY city_slug, fulfilment_mode, stage, outcome;

\echo
\echo 'Paid-order status distribution for the same cohort (cancelled/returned states are visible, not silently merged into delivered).'

WITH params AS (
  SELECT
    now() - make_interval(days => :lookback_days) AS since_at,
    now() AS until_at
),
first_payment AS (
  SELECT
    e."orderId",
    MIN(e."createdAt") AS payment_confirmed_at
  FROM "OrderEvent" e
  WHERE e."toStatus" = 'PAYMENT_CONFIRMED'
  GROUP BY e."orderId"
),
paid_cohort AS (
  SELECT fp."orderId"
  FROM first_payment fp
  CROSS JOIN params p
  WHERE fp.payment_confirmed_at >= p.since_at
    AND fp.payment_confirmed_at < p.until_at
)
SELECT
  COALESCE(NULLIF(trim(s."citySlug"), ''), 'UNMAPPED_LEGACY') AS city_slug,
  CASE
    WHEN NULLIF(trim(COALESCE(s.cuisine, '')), '') IS NULL THEN 'Mode Q'
    ELSE 'Mode F'
  END AS fulfilment_mode,
  o.status AS current_order_status,
  COUNT(*) AS order_count,
  COUNT(*) FILTER (WHERE o."deliveredAt" IS NOT NULL) AS orders_that_reached_delivered
FROM paid_cohort pc
JOIN "Order" o ON o.id = pc."orderId"
JOIN "Store" s ON s.id = o."storeId"
GROUP BY city_slug, fulfilment_mode, o.status
HAVING COUNT(*) >= :minimum_cohort_size
ORDER BY city_slug, fulfilment_mode, o.status;

ROLLBACK;
