# Local Platform Infrastructure

**Status: Partial.** The optional `platform` Compose profile contains Redpanda and Valhalla. No Flink job directory or Temporal worker workspace exists in the current repository tree.

| Service | Purpose | Host port | ADR |
| --- | --- | ---: | --- |
| `redpanda` | Optional Kafka-compatible event bus | 19092 Kafka, 19644 admin, 18082 PandaProxy | [ADR-030](adr/030-redpanda-event-bus.md) |
| `valhalla` | Optional road-network ETA/map matching | 8002 HTTP | [ADR-040](adr/040-map-matching-strategy.md) |

Start with `docker compose --profile platform up -d redpanda valhalla`.

## Not deployed

- Temporal ADR-035 remains Proposed. `apps/backend/temporal-worker` is absent and no caller starts a workflow; the in-process order/refund path remains authoritative.
- Flink SQL jobs are absent. The monolith best-effort increments Redis counters during ad-event ingestion; no deduplication or reconciliation consumer exists. Counters are approximate and can be lost on Redis failure, so they are not audited billing evidence.
- ScyllaDB/warehouse projections are not implemented.

PostgreSQL remains the durable transactional store; Redis remains the hot-path store. Redpanda and Valhalla are optional. Valhalla falls back to straight-line ETA when unavailable or without tiles. Teardown with `docker compose --profile platform down`; add `-v` only when intentionally deleting local data.
