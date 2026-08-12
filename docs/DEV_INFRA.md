# Local Platform Infra (Redpanda, Valhalla, Temporal)

Runbook for the Phase 3 roadmap platform services, local dev mode only. No
cloud, no Terraform — just the shared compose file (`docker-compose.yml`),
profiles included.

| Service | Purpose | Ports (host) | ADR |
| --- | --- | --- | --- |
| `redpanda` | Kafka API-compatible event bus | `19092` Kafka, `19644` admin, `18082` PandaProxy | [ADR-030](adr/030-redpanda-event-bus.md) |
| `valhalla` | Road-network routing engine | `8002` HTTP | [ADR-040](adr/040-map-matching-strategy.md) |
| `temporal` | Saga / workflow orchestration | `7233` gRPC | [ADR-035](adr/035-temporal-saga-orchestration.md) |
| `temporal-ui` | Temporal web console | `7234` (→ container 8080) | — |

All four are behind the `platform` profile, same convention as `typesense`
(`search`) and `prometheus` (`monitoring`): not pulled/started by a plain
`docker compose up -d`.

## 1. Start

```bash
docker compose --profile platform up -d redpanda valhalla temporal temporal-ui
```

Only Redpanda needs the network-address flags; Valhalla and Temporal are stock
images. First start pulls ~2 GB of images.

## 2. Environment variables

Add to `.env` (monolith + ws-gateway read these at boot):

| Variable | Value | Consumed by |
| --- | --- | --- |
| `REDPANDA_BROKERS` | `localhost:19092` | (future) monolith producer seam — see §4 |
| `KAFKA_BROKER` | `localhost:19092` | already declared in `docs/ENV.md` (Stage 1 table); Kafka-API compatible → Redpanda |
| `VALHALLA_URL` | `http://localhost:8002` | monolith `server.ts` → `createEtaProvider` (`packages/modules/eta`) |
| `TEMPORAL_URL` | `http://localhost:7233` | (future) saga orchestration client |

Restart monolith/ws-gateway after changing `.env`.

## 3. Verify

```bash
# Redpanda — cluster health
docker compose exec redpanda rpk cluster health --api-urls localhost:9644
# should print "Healthy: true" for all categories

# Redpanda — topic smoke test (optional)
docker compose exec redpanda rpk topic create order.events --api-urls localhost:9644
docker compose exec redpanda rpk topic list --api-urls localhost:9644

# Valhalla — status endpoint
curl -s http://localhost:8002/status | head -c 400
# {"version":"3.5.1","tileset_last_modified":0,...} — "tileset_last_modified":0
# is expected in dev until you build tiles (see infra/valhalla/custom_files/README.md)

# Valhalla — end-to-end (only after tiles exist)
curl -s -X POST http://localhost:8002/sources_to_targets -H 'Content-Type: application/json' \
  -d '{"sources":[{"lat":28.4595,"lng":77.0266}],"targets":[{"lat":28.4777,"lng":77.0330}],"costing":"auto"}'

# Temporal — gRPC health
docker compose exec temporal tctl --address temporal:7233 workflow list
# web UI
open http://localhost:7234
```

## 4. What stays a seam

Nothing in TS source was changed this pass — services are infra-only. The
consumer code is already wired:

- **Redpanda producer seam:** monolith publishes WS events with
  `redis.publish('ws:broadcast', ...)` at `apps/backend/monolith/src/server.ts`
  lines **877** (`order.substituted`), **928** (`order.status`), **1572**
  (`dispatch.assigned`). `ws-gateway` subscribes to that channel
  (`apps/backend/ws-gateway/src/gateway.ts:55`). A Redpanda producer plugs in
  by adding a `kafkajs` client behind `REDPANDA_BROKERS` and emitting to
  `order.*` topics alongside (or instead of) the Redis publish — same payload
  envelope. No dependency added this pass; `kafkajs` is not in
  `pnpm-lock.yaml`.
- **Valhalla ETA seam:** already live. `server.ts:1634` wires
  `createEtaProvider({ valhallaUrl: process.env['VALHALLA_URL'] })`; road ETA
  when set, haversine fail-open otherwise (`packages/modules/eta/src/index.ts`).
  Nothing else needed — Valhalla server is the only missing piece, now in
  compose. Map-match daemon (trace_route) remains out of scope.
- **Temporal seam:** no client code yet. `temporalio/auto-setup` reuses the
  repo's `postgres` service (auto-setup creates `temporal` +
  `temporal_visibility` databases on first boot; `DB=postgres12_pgx`). A real
  dedicated DB cluster is a prod concern only.

## 5. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `rpk` health says unhealthy but server started | give it 30–60s; check `docker compose logs redpanda` |
| Valhalla `sources_to_targets` errors | no tiles built — expected, app fails open to haversine |
| `docker compose` v5 rejects `--profile platform up` | use `COMPOSE_PROFILES=platform docker compose up -d redpanda valhalla temporal temporal-ui` |
| Temporal UI blank / can't reach server | `temporal-ui` connects via compose DNS (`temporal:7233`) — don't override `TEMPORAL_ADDRESS` |

## 6. Teardown

```bash
docker compose --profile platform down          # keep volumes (topics, tiles)
docker compose --profile platform down -v       # wipe redpanda-data
# Temporal history lives in the `temporal`/`temporal_visibility` DBs inside
# `pgdata` — drop with: docker compose down -v (wipes ALL local data)
```

