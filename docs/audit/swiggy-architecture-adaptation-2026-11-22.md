# Swiggy architecture patterns adapted for Faltu — 2026-11-22

**Status:** Partial — current-source review and a focused consumer hardening patch; runtime, CI, deployment and Android acceptance not executed.  
**Reviewed base:** `master` at `daa5b9ac271e6fdf654f9df985ea00a987c93db2` (2026-11-21T08:29:06Z).  
**Product boundary:** Grocery / quick commerce and restaurant delivery ONLY; no dine-in, booking, travel, events or third-party task marketplace.

## 1. Evidence discipline

| Signal | Classification | Dated source | What it does **not** prove |
| --- | --- | --- | --- |
| Geospatial serviceability considers road accessibility, travel time, traffic and rider capacity, not just radius | Swiggy documented | [Engineering challenges](https://medium.com/swiggy-bytes/engineering-challenges-at-swiggy-430dea6c86a3), 2021-03-15 | Swiggy's current geospatial implementation, Faltu's actual launch-city capacity |
| Swiggy described 400+ services and 130+ involved in fulfillment | Historical Swiggy documented | [Resilient microservices](https://medium.com/swiggy-bytes/designing-resilient-microservices-part-1-6a72fe964759), 2021-11-24 | Current service count, need to copy a distributed topology |
| A badly scoped event-pipeline feature flag stopped unrelated order topics and caused a 95-minute incident in 2022 | Swiggy incident documented | [Breaking the event pipeline](https://medium.com/swiggy-bytes/behindthebug-breaking-the-event-pipeline-a-migration-gone-wrong-23ed215d6754), 2023-10-30 | Internal Kafka/SQS topology as of 2026 |
| An engineering architect discussed Kafka/Confluent for event-driven workloads and reduced maintenance burden | Swiggy interview documented | [Platform evolution](https://www.frontier-enterprise.com/swiggys-platform-evolution-from-food-to-fast-data/), 2025-05-27 | Justification to add brokers or managed cloud services to Faltu |
| Exact Swiggy order/dispatch internals, current release architecture, failure-recovery algorithms | Unknown | No authorized internal evidence | Never copy code or advertise inferred internals as observed |

This is an adaptation of **principles**, not a clone of proprietary services or screens. The optional REA harness PR #296 is not a verified active runtime; do not invoke it without MCP/runtime checks and explicit authorization.

## 2. Faltu's current bounded contexts (source)

- HTTP composition: `apps/backend/monolith/src/server.ts`, with domain packages under `packages/modules/*`; preserve no sibling domain-package imports and inject cross-domain operations in the composition root.
- Durable truth: `packages/db/prisma/schema.prisma` and PostgreSQL. Canonical order transitions: `packages/modules/order/src/state-machine.ts`; OrderEvent history stays audited. Prices and balances use integer paisa.
- Grocery: catalog listing is **not** stock; inventory reservation/consume/release and dark-store picking have distinct lifecycle effects.
- Food: partner menu and preparation/acceptance are **not** grocery stock-slot reservation. Share order identity, payments and dispatch; keep fulfillment policy separate.
- Delivery: dispatch and ETA have separate modules; current serviceability and measured ETA are not guaranteed by their presence.
- Live updates: separate WebSocket gateway via Redis pub/sub. Neither Redis pub/sub nor optional `packages/modules/event-bus` Kafka mirror is durable business truth.
- Reliable side effects already have focused PostgreSQL outbox paths: `apps/backend/monolith/src/refund-order-outbox-worker.ts` and the webhooks delivery worker. They are at-least-once and require idempotent effects/receivers.

**Do not** replace this monolith with hundreds of microservices, introduce a service mesh, Kafka-backed money transitions, speculative ML ETA, or a new operational database to imitate a competitor.

## 3. One immediate implementation: event consumer failure isolation

Before this patch, `createBusConsumer` invoked `onMessage` without a per-message error boundary. A synchronous projection exception could reject KafkaJS's `eachMessage` callback and affect later consumption; an asynchronous rejection could escape because the callback was not awaited.

This patch:
1. Allows synchronous **or** asynchronous projection callbacks and awaits completion.
2. Catches/logs handler failures per message without logging the original payload; later messages remain eligible for handling.
3. Adds unit regressions for synchronous throw and Promise rejection.
4. Explicitly scopes this behavior to best-effort monitors and projections.

**Trade-off:** The failed record is skipped. This is acceptable only for optional telemetry/projections with separate recovery/rebuild arrangements. It is **not** safe for mandatory order creation, stock movement, payment capture, refunds, rider assignment, or settlement. Those require PostgreSQL-backed state/journals/outbox, deduplication, retries, reconciliation and alerts. Kafka transport errors, broker disconnect/restart behavior, high-volume projection replay and production behavior are not validated by this unit test.

## 4. Architectural priorities and release gates

| Priority | Owner/profile | Work boundary | Acceptance evidence |
| --- | --- | --- | --- |
| P0 | DevOps/SRE + QA/reliability | Restore runner-backed CI; [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) open at review | `pnpm verify`, PostgreSQL/Redis integration, security and Android workflows run on an allocated runner for the exact head SHA |
| P0 | Operations/Legal + dispatch/security | Approve rider eligibility policy, then enforce across rider availability, offers and acceptance; [#98](https://github.com/mbaliram00-wq/faltu-project/issues/98) | Ineligible actors denied; existing active deliveries preserved; KYC retention approved; field QA |
| P1 | Order + payments + fulfillment | Keep post-checkout add-items disabled until request-scoped durable idempotency and recovery; [#229](https://github.com/mbaliram00-wq/faltu-project/issues/229) | Replay, payload-conflict, concurrent-request, post-stock and post-money crash tests against disposable PostgreSQL |
| P1 | Fulfillment + QA/reliability | Finish read-only stock effect reconciliation before any audited repair; [#172](https://github.com/mbaliram00-wq/faltu-project/issues/172) | Open-order and substitution evidence, no inferred physical counts or automatic mutation |
| P1 | Serviceability + product/operations | Durable reviewed Bihar city activation; [#228](https://github.com/mbaliram00-wq/faltu-project/issues/228) | Unknown/unpublished/incomplete city fails closed; real outlet/rider capacity input authorized |
| P1 | Dispatch + analytics | Measure separate grocery and restaurant ETA error and stage durations; [#173](https://github.com/mbaliram00-wq/faltu-project/issues/173) | Sample counts, p50/p90/p95, freshness, fallback and city breakdown from real OrderEvent data |
| P2 after measurement | Product + backend + mobile/web | Cache and read-path optimization; offline/retry/empty/error/loading states; low-end Android polish | Measured cost/order, crash-free sessions, request p95, conversion and support contact rate; no unmeasured vendor additions |

Profiles are suggested **owners**, not agents that executed this work.

## 5. Verification for this branch

- Focused source review and two test cases authored in `packages/modules/event-bus/src/event-bus.test.ts`.
- Required execution: `pnpm --filter @faltu/modules/event-bus test`, `pnpm --filter @faltu/modules/event-bus build`, `pnpm check:docs`, `pnpm verify`.
- Integration acceptance: simulate one poison event followed by a good event, an offline/reconnecting broker, asynchronous handler rejection, process restart, duplicate delivery and high-volume stream; confirm best-effort loss is observable and no mandatory financial/order effect depends on this consumer.
- On Android, verify rider offline/reconnect/replay and order timeline recovery on a real low-end device; these tests are **not** completed by this PR.
- No local clone, PNPM invocation, Docker/PostgreSQL/Redis run, REA session, device test, live-money transaction or staging deployment performed through the GitHub-only connection.

Keep the PR draft and unmerged until exact-head CI and relevant integration review are available. Check overlap with pending portfolio/cleanup PRs before merge.
