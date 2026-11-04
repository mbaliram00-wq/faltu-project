# Phase 4 — CI and infrastructure cost audit

**Baseline:** `master` at `2d91edca5577db9f40a3914d9ff44b25ba86872`  
**Scope:** GitHub Actions, dependency installation, Docker builds, Compose services and external infrastructure seams.  
**Execution:** audit and evidence report only. No workflow or production infrastructure was changed because the relevant CI workflow already has an open PR (#105), the repeated gate failures have no actionable logs, and no runtime cost/usage telemetry is available.

## Executive result

- No defensible dollar-cost or runtime savings can be claimed from repository configuration alone.
- No evidence supports removing PostgreSQL, Redis, Redpanda or Valhalla.
- Temporal is explicitly documented as dormant scaffolding; its Compose services are optional behind the `platform` profile. It is a deletion candidate, not a hot-path dependency.
- Flink documentation is inconsistent with the current Compose file: the Compose comments say Flink jobs/services were removed, while `docs/DEV_INFRA.md` still describes a Flink service, UI and SQL job submission.
- CI repeats dependency installation across isolated jobs, but `actions/setup-node` already enables pnpm store caching. Build cache and runtime savings need measurement before changing the pipeline.
- The recurring `gate (24)` failure cannot be diagnosed from available GitHub job metadata: steps and downloadable logs are absent.

## CI findings

### 1. Full gate is a single serial verification command

`package.json` defines `verify` as package builds, typecheck, coverage tests, app coverage checks, lint, full workspace build and repository integrity checks. The `gate` job runs all of it in one step (`pnpm verify`).

Integration and Docker jobs both declare `needs: [gate]`. A failure in any earlier verify stage prevents those independent integration and image checks from running. This makes a failed gate a broad blocker and reduces diagnostic separation.

**Recommendation:** first restore actionable CI logs and collect duration/failure data. Then consider splitting fast deterministic checks from build/test and allowing independent integration/Docker jobs to run when their own prerequisites are met. Do not weaken required checks or mark failed jobs successful.

### 2. Dependency installation is repeated across jobs

The gate, integration job and Docker build contexts each perform installs/fetches. GitHub jobs use separate runners, so a workspace install cannot be shared as a live filesystem between them. The workflow already uses `actions/setup-node` with `cache: pnpm`, so the pnpm package store is cached.

**Recommendation:** inspect cache hit rates and job timings before adding caches or artifacts. Avoid uploading/restoring the entire `node_modules` tree; pnpm's store cache is the existing simpler mechanism.

### 3. Docker build caching is not configured in CI

The Docker job builds the monolith and WebSocket gateway separately using the same repository context. The Dockerfiles each run `pnpm fetch`, install offline, build workspace packages and compile their service. No BuildKit GitHub Actions cache configuration is visible in `.github/workflows/ci.yml`.

**Recommendation:** measure both image build durations and cacheable layer reuse. If Docker builds are a material bottleneck, trial BuildKit `cache-from/cache-to` with the GitHub Actions cache backend and verify cache isolation. Do not combine the two service images or change runtime image contents without a separate image-size/startup/security review.

### 4. Repeated gate failure is not attributable from current evidence

PR #117's check run `41763936355` reports `gate (24)` failure. GitHub returned no job steps and no downloadable logs. The same pattern has been reported on the earlier cleanup PRs. The workflow itself defines a normal `ubuntu-latest` runner and a single `pnpm verify` step, but this metadata does not reveal whether the cause is runner provisioning, install, tests, lint or build.

**Action:** treat this as an observability/CI diagnosis blocker. Obtain a rerun with accessible logs or inspect repository Actions settings and runner availability in GitHub. Do not patch code or claim a runner outage without the missing evidence.

### 5. Existing CI PR overlap

PR #105 is open and changes `.github/workflows/ci.yml`. This phase intentionally did not edit that workflow or create a competing CI implementation. PR #106 adds buyer-mobile TSX test coverage; PR #107 changes workspace integrity checks. Review those together with the current CI workflow before redesigning job boundaries.

## Infrastructure findings

| Component | Evidence in repository | Decision |
|---|---|---|
| PostgreSQL | Required by monolith, migrations, integration CI and Compose | **Keep** |
| Redis | Used by monolith, WebSocket gateway, rate limiting, cart/state and integration CI | **Keep** |
| Redpanda/Kafka | Event-bus package uses KafkaJS; monolith injects producer; Compose service is optional under `platform` | **Keep optional**; not a request-path source of truth |
| Valhalla | ETA provider and map-match seams are wired; fail-open fallback exists | **Keep optional**; validate tiles/coverage before operational adoption |
| Temporal | `docs/DEV_INFRA.md` explicitly says dependency injection is empty and no workflow caller starts sagas; Compose services are optional | **Dormant/deletion candidate**; remove only after ADR/roadmap owner confirms no near-term adoption |
| Flink | Current Compose comments say Flink jobs were removed; `docs/DEV_INFRA.md` still describes Flink services/jobs | **Documentation drift**; no active Compose service should be assumed |
| Typesense | Optional Compose `search` profile | Keep optional until catalog search usage and production topology are verified |
| Prometheus/Alertmanager | Optional `monitoring` profile, with secret-file protections | Keep optional; observability is not safe to remove based on local Compose alone |

## Safe simplifications deliberately not applied

1. **Do not remove Temporal services in this PR.** The code/docs say they are dormant, but an ADR and roadmap may represent an intentional future commitment. Confirm ownership and delete the services, worker scaffolding and stale docs together if that commitment is abandoned.
2. **Do not remove Redpanda.** The event-bus package has real KafkaJS producer wiring and the monolith composes it. Redis remains the reliable hot-path mirror, but that does not make the event-bus package unused.
3. **Do not remove Valhalla.** ETA and map-match code have real integration seams and fail-open behavior. Lack of local tiles is not proof that the capability is dead.
4. **Do not remove Redis or PostgreSQL.** Both have broad runtime and test dependencies.
5. **Do not add more infrastructure or orchestration layers** without measured demand.

## Measurements required before claiming savings

Collect a representative baseline over at least several CI runs:
- per-job queue time, execution time, failure rate and rerun rate;
- pnpm cache hit/miss and bytes transferred;
- Docker image build time, layer cache hit rate, image size and build context size;
- image pull/storage costs and deployed CPU/memory utilization;
- actual profile/service activation frequency and dependent application traffic;
- Redpanda publish volume and failure rate; Valhalla request volume/fallback rate; Redis command volume; Temporal workflow starts (currently documented as none).

No production telemetry or cloud billing data was available in this repository audit, so savings are **unquantified**.

## Next action

1. Resolve CI log visibility and determine the actual failing `pnpm verify` stage.
2. Review PRs #105–#107 for their intended CI/test changes before editing workflow definitions.
3. Correct the Flink/Temporal infrastructure documentation drift.
4. Ask the roadmap owner whether Temporal remains a committed near-term capability; if not, remove its dormant Compose/UI scaffolding and stale references in a dedicated, reviewable PR.
5. Measure CI and runtime baselines before introducing caching complexity or deleting optional services.
