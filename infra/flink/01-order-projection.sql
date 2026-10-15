-- Flink SQL — order projection (ETERNAL_SPLIT / SRE_OBSERVABILITY.md).
--
-- Mirrors `faltu.events` order.transitions into Redis counters for ops
-- dashboards. Incremental counts only: if the job loses state, previously
-- published counts survive and the next reconciliation corrects the total —
-- never republish a running total (Zomato ads lesson: total-count jobs reset
-- to zero on state loss).
--
-- Postgres stays the only durable order of record. This is a projection.
-- Run: COMPOSE_PROFILES=platform docker compose --profile platform up -d flink
--      (Kafka API localhost:19092, Redis localhost:6379)

CREATE TABLE order_transitions (
  event STRING,
  data ROW<
    orderId STRING,
    fromStatus STRING,
    toStatus STRING,
    storeId STRING,
    at STRING
  >,
  event_time AS TO_TIMESTAMP(`data`.`at`),
  WATERMARK FOR event_time AS event_time - INTERVAL '5' SECOND
) WITH (
  'connector' = 'kafka',
  'topic' = 'faltu.events',
  'properties.bootstrap.servers' = 'redpanda:29092',
  'properties.group.id' = 'flink-order-projection',
  'scan.startup.mode' = 'latest-offset',
  'format' = 'json',
  'json.ignore-parse-errors' = 'true'
);

CREATE TABLE order_status_counts (
  status STRING,
  cnt BIGINT,
  PRIMARY KEY (status) NOT ENFORCED
) WITH (
  'connector' = 'redis',
  'host' = 'redis-state',
  'port' = '6379',
  'format' = 'json',
  'key' = 'faltu:proj:order-status:' || `status`
);

INSERT INTO order_status_counts
SELECT
  `data`.`toStatus` AS status,
  COUNT(*) AS cnt
FROM order_transitions
WHERE event = 'order.transitions' AND `data`.`toStatus` IS NOT NULL
GROUP BY `data`.`toStatus`;
