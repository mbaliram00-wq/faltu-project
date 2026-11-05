# Phase 5 Infrastructure Audit

- Temporal ADR-035 remains Proposed; the worker workspace and workflow caller are absent. The unused Temporal server and UI were removed from the optional Compose profile.
- Flink SQL jobs and `infra/flink/` are absent. The infrastructure runbook now reflects the actual Compose services.
- The monolith best-effort increments Redis impression/click counters during ad-event ingestion and optionally emits to Redpanda. No Flink deployment, deduplication consumer, or reconciliation job exists; counters are approximate and may be lost on Redis failure, so they are not audited billing evidence.
- Retain optional Redpanda and Valhalla because the event-bus and ETA integration seams exist.

Verification: GitHub tree/source review and PR diff inspection. Local Compose validation, tests, and runtime smoke tests remain outstanding; require CI before merge.
