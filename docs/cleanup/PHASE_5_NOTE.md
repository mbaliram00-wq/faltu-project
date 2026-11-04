# Phase 5 Infrastructure Audit

- Temporal ADR-035 remains Proposed; the worker workspace and workflow caller are absent. The unused Temporal server and UI were removed from the optional Compose profile.
- Flink SQL jobs and `infra/flink/` are absent. The infrastructure runbook now reflects the actual Compose services.
- Ads emits analytics events and reads Redis counters, but no counter projection consumer exists. Missing counters yield zero relevance; end-to-end ads ranking is unverified and remains a separate implementation gap.
- Retain optional Redpanda and Valhalla because the event-bus and ETA integration seams exist.

Verification: GitHub tree/source review and PR diff inspection. Local Compose validation, tests, and runtime smoke tests remain outstanding; require CI before merge.
