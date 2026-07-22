# ADR-035: Temporal for Saga Orchestration

**Status:** Proposed **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[SAGA_PATTERNS.md](../SAGA_PATTERNS.md), [ARCHITECTURE.md](../ARCHITECTURE.md#shared-infrastructure-services)

## Context

We need a workflow engine for long-running sagas — refund flows (release stock, reverse payment, notify buyer), delivery
failure recovery (re-attempt, return, settlement), and multi-vendor orders (split order, coordinate per-vendor
fulfilment, reconcile). Requirements include deterministic replay for fault tolerance, TypeScript SDK to match the
team's language stack (Go SDK available for future polyglot needs), and visibility tooling for debugging running
workflows.

## Decision

Adopt Temporal as the saga orchestration engine. Temporal provides deterministic workflow replay (workflow code
re-executes from event history on recovery), first-class Go and TypeScript SDKs, and a web UI for inspecting workflow
state, stack traces, and pending activities.

- **Workflow patterns:** Orchestration-based sagas with compensating transactions (see `@faltu/saga-patterns`)
- **Activities:** Idempotent, stateless task handlers — one activity per saga step
- **Retry:** Configurable per-activity retry policies with exponential backoff
- **Signal/Query:** External signals (payment confirmation, delivery status) advance workflow state; queries expose
  current workflow progress
- **Deployment:** Temporal Server (self-hosted or Temporal Cloud) with PostgreSQL or Cassandra visibility store

## Consequences

- **Gain:** Reliable saga execution — workflows survive process crashes, pod restarts, and full service outages via
  deterministic replay.
- **Gain:** Visibility into workflow state — Web UI shows running/completed/failed workflows, stack traces for stuck
  workflows, and pending activities.
- **Lose:** Operational complexity of running Temporal Server — requires managing the Temporal cluster (matching,
  history, worker services) or paying for Temporal Cloud.

## Alternatives Considered

- **Camunda:** Java-focused ecosystem, heavier runtime, BPMN modeling adds process diagram overhead for code-centric
  teams.
- **AWS Step Functions:** Cloud lock-in (AWS-only), 1-year maximum execution duration, no deterministic replay for local
  development.
- **Custom event-driven (Redpanda consumers + state tables):** No built-in state persistence for in-flight sagas —
  debugging requires reconstructing workflow state from event logs manually.
