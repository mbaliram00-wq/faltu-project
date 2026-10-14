-- Flink SQL — ads dedupe counters (ETERNAL_SPLIT / ZOMATO_ADS_BENCHMARK.md).
--
-- Deduplicates impressions/clicks per (user, campaign, event type) over a
-- 2-hour TTL state window and publishes INCREMENTAL counts to Redis. The
-- recon job (03) fixes totals offline from the analytics log, so this job does
-- not need to hold user IDs for 24h.
--
-- Copied from Zomato's 2025-04 remodel, not their original 150GB state job:
--   TTL 2h (was 24h), incremental counts, recon replaces the running total.
--
-- Run: COMPOSE_PROFILES=platform docker compose --profile platform up -d flink
--      (Kafka localhost:19092, Redis localhost:6379, state TTL 2h via the
--       table option below)

CREATE TABLE ad_events (
  event STRING,
  data ROW<
    campaignId STRING,
    userId STRING,
    eventType STRING,
    at STRING
  >,
  event_time AS TO_TIMESTAMP(`data`.`at`),
  WATERMARK FOR event_time AS event_time - INTERVAL '60' SECOND
) WITH (
  'connector' = 'kafka',
  'topic' = 'faltu.analytics',
  'properties.bootstrap.servers' = 'redpanda:29092',
  'properties.group.id' = 'flink-ads-dedupe',
  'scan.startup.mode' = 'latest-offset',
  'format' = 'json',
  'json.ignore-parse-errors' = 'true',
  'state.ttl' = '2 h'
);

CREATE TABLE ad_event_counts (
  campaignId STRING,
  eventType STRING,
  cnt BIGINT,
  PRIMARY KEY (campaignId, eventType) NOT ENFORCED
) WITH (
  'connector' = 'redis',
  'host' = 'redis-state',
  'port' = '6379',
  'format' = 'json',
  'key' = 'faltu:ads:count:' || `campaignId` || ':' || `eventType`
);

-- One row per distinct (user, campaign, type) arriving in each 60s window:
-- later duplicates for the same key are absorbed by the 2h TTL state.
INSERT INTO ad_event_counts
SELECT
  `data`.`campaignId` AS campaignId,
  `data`.`eventType` AS eventType,
  COUNT(DISTINCT `data`.`userId`) AS cnt
FROM ad_events
WHERE event LIKE 'ads:%'
  AND `data`.`campaignId` IS NOT NULL
  AND `data`.`eventType` IN ('impression', 'click')
  AND `data`.`userId` IS NOT NULL
GROUP BY
  TUMBLE(event_time, INTERVAL '60' SECOND),
  `data`.`campaignId`,
  `data`.`eventType`;
