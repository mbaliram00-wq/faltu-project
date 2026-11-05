# Rider onboarding domain

This package currently contains only the policy-neutral application review
state machine. It intentionally has no PII fields, document-type checklist,
file upload, face/liveness processing, persistence, HTTP routes, or dispatch
integration.

Do not wire it into production eligibility until the rider KYC policy gate in
`docs/audit/rider-kyc-policy-and-architecture-gate-2026-10-31.md` is resolved,
a reviewed schema/migration exists, and legacy rider access has a safe
backfill plan.
