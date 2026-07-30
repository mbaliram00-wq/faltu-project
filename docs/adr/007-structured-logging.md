# ADR-007: Structured Logging over console.log

**Status:** Accepted **Date:** 2026-04-01

## Context

`console.log` in production bundles: (a) leaks PII (order details, phone numbers), (b) bypasses structured log pipeline,
(c) breaks log-based alerting, (d) is invisible to observability tools.

## Decision

All logging through `@faltu/resilience` `StructuredLogger`. Required fields: `correlationId`, `service`, `level`,
`event`. `console.log` is banned outside dev.

## Consequences

- **Gain:** Structured JSON logs. Correlation ID tracing across services. PII scrubbing. Alert-compatible format.
- **Lose:** More verbose logging calls. Developer friction during debugging (can't just `console.log`).
- **Enforcement:** Auditor check flags console calls at CRITICAL/HIGH severity.
