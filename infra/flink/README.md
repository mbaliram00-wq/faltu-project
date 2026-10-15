# Flink SQL jobs (local, `platform` profile)

Three jobs over the Redpanda bus. All are **projections** — Postgres stays the
only durable order of record (`docs/IMPLEMENTATION_STATUS.md`).

| Job | Reads | Writes | Notes |
| --- | --- | --- | --- |
| `01-order-projection.sql` | `faltu.events` `order.transitions` | Redis `faltu:proj:order-status:{status}` | Incremental counts; ops dashboards only |
| `02-ads-dedupe.sql` | `faltu.analytics` `ads:*` | Redis `faltu:ads:count:{campaignId}:{type}` | 2h dedupe TTL, 60s windows |
| `03-ads-recon.sql` | `faltu.analytics` `ads:*` | Redis `faltu:ads:recon:{campaignId}:{type}` | Hourly totals; reader takes max(incremental, recon) |

Model copied from Zomato's 2025-04 real-time streaming remodel (99% state
reduction, zero downtime since) but at local scale: no 150GB dedupe state, no
separate S3 lake. The jobs reuse the `platform` compose profile.

> **Unverified.** `docker compose config` validates the `flink` service and the
> SQL parses syntactically, but no job has been submitted against a live
> JobManager. The Redis connector (`flink-connector-redis`), the exact
> `faltu.events` / `faltu.analytics` row shapes, and the `TUMBLE` / state-TTL
> semantics are all untested. Run §Run below before treating any key as real.

## Run

```bash
COMPOSE_PROFILES=platform docker compose --profile platform up -d redpanda flink
# submit each job
for f in infra/flink/*.sql; do
  docker compose exec flink /opt/flink/bin/sql-client.sh -f "/opt/flink/usrlib/$(basename "$f")"
done
```

## Fail-open guarantee

The bus publishes with a no-throw contract (`packages/modules/event-bus`), so
checkout never blocks on these jobs. If Flink is down, Redis projections simply
stop advancing and the next recon run catches up.

## Not in scope

ScyllaDB/warehouse projection, Flink 1.8 Java jobs, Flink on Kubernetes.
See `docs/IMPLEMENTATION_STATUS.md`.
