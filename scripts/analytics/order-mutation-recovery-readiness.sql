\pset pager off
\set ON_ERROR_STOP on
\set lookback_days 30
\set stale_minutes 5

-- Aggregate-only recovery triage; never mutates money, orders, or inventory.
-- Operate on an approved read replica or de-identified staging DB only.
-- The mutation ledger exists only after the additive PR #284 migration.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';

WITH params AS (
  SELECT
    now() - make_interval(days => :lookback_days) AS window_start,
    now() - make_interval(mins => :stale_minutes) AS stale_before
),
mutations AS (
  SELECT
    m.state,
    m."createdAt",
    m."updatedAt",
    s.id IS NOT NULL AS stock_operation_present,
    s.status AS stock_operation_status
  FROM "OrderMutationIdempotency" m
  LEFT JOIN "StockOperation" s
    ON s."operationKey" = m."stockOperationKey"
  CROSS JOIN params p
  WHERE m."createdAt" >= p.window_start
),
summary AS (
  SELECT
    m.state,
    COUNT(*) AS mutation_count,
    COUNT(*) FILTER (WHERE m."updatedAt" < p.stale_before) AS stale_count,
    COUNT(*) FILTER (
      WHERE m.state IN ('STOCK_RESERVED', 'PAYMENT_UPDATED', 'COMPENSATING', 'COMMITTING')
        AND NOT m.stock_operation_present
    ) AS advanced_without_stock_journal_count,
    COUNT(*) FILTER (
      WHERE m.state IN ('STOCK_RESERVED', 'PAYMENT_UPDATED', 'COMPENSATING', 'COMMITTING')
        AND m.stock_operation_present
        AND m.stock_operation_status <> 'committed'
    ) AS advanced_with_noncommitted_stock_journal_count,
    ROUND(EXTRACT(EPOCH FROM (now() - MIN(m."createdAt")))::numeric / 60, 1) AS oldest_age_minutes,
    ROUND(EXTRACT(EPOCH FROM (now() - MIN(m."updatedAt")))::numeric / 60, 1) AS oldest_unmodified_minutes
  FROM mutations m
  CROSS JOIN params p
  GROUP BY m.state
)
SELECT
  state,
  mutation_count,
  stale_count,
  advanced_without_stock_journal_count,
  advanced_with_noncommitted_stock_journal_count,
  oldest_age_minutes,
  oldest_unmodified_minutes
FROM summary
ORDER BY
  CASE state
    WHEN 'PREPARED' THEN 1
    WHEN 'STOCK_RESERVED' THEN 2
    WHEN 'PAYMENT_UPDATED' THEN 3
    WHEN 'COMPENSATING' THEN 4
    WHEN 'COMMITTING' THEN 5
    WHEN 'COMPLETED' THEN 6
    WHEN 'FAILED' THEN 7
    ELSE 8
  END;

-- Open mutations that have aged beyond the lease duration are recovery
-- candidates only, not permission to release stock or change payment state.
WITH params AS (
  SELECT now() - make_interval(mins => :stale_minutes) AS stale_before
)
SELECT
  m.state,
  COUNT(*) AS stale_unfinished_mutations
FROM "OrderMutationIdempotency" m
CROSS JOIN params p
WHERE m.state NOT IN ('COMPLETED', 'FAILED')
  AND m."updatedAt" < p.stale_before
GROUP BY m.state
ORDER BY m.state;

ROLLBACK;
