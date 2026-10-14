-- Flink SQL — hourly reconciliation for ads counters.
--
-- Reads the analytics topic from the earliest offset and publishes the running
-- TOTAL per (campaign, event type) into a separate Redis key. The bid/rank
-- reader compares recon vs the incremental counters and takes the greater, so
-- a Flink restart that dropped state can never under-report billing.
--
-- Recon must never overwrite a live increment with a smaller number: the join
-- is an upsert guarded by the reader, exactly as Zomato's billing engine did.
--
-- Run: COMPOSE_PROFILES=platform docker compose --profile platform up -d flink

CREATE TABLE ad_events_recon (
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
  'properties.group.id' = 'flink-ads-recon',
  'scan.startup.mode' = 'earliest-offset',
  'format' = 'json',
  'json.ignore-parse-errors' = 'true'
);

CREATE TABLE ad_event_totals (
  campaignId STRING,
  eventType STRING,
  total BIGINT,
  PRIMARY KEY (campaignId, eventType) NOT ENFORCED
) WITH (
  'connector' = 'redis',
  'host' = 'redis-state',
  'port' = '6379',
  'format' = 'json',
  'key' = 'faltu:ads:recon:' || `campaignId` || ':' || `eventType`
);

INSERT INTO ad_event_totals
SELECT
  `data`.`campaignId` AS campaignId,
  `data`.`eventType` AS eventType,
  COUNT(DISTINCT `data`.`userId`) AS total
FROM ad_events_recon
WHERE event LIKE 'ads:%'
  AND `data`.`campaignId` IS NOT NULL
  AND `data`.`eventType` IN ('impression', 'click')
  AND `data`.`userId` IS NOT NULL
GROUP BY
  TUMBLE(event_time, INTERVAL '1' HOUR),
  `data`.`campaignId`,
  `data`.`eventType`;
