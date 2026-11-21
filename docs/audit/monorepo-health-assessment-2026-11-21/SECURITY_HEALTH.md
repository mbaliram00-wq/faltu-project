# Security Health

## Secrets and credentials

- `.env` is gitignored and has mode `0600`.
- No tracked `.env` file was found.
- A targeted secret-pattern scan did not find committed high-value credentials.
- `.env` contains empty provider credentials and placeholder values for some optional services.
- `OTP_HMAC_SECRET` and `PAYMENT_WEBHOOK_SECRET` are set locally (values redacted).
- `RAZORPAY_WEBHOOK_SECRET` is still a placeholder.
- `AUTH_DEV_LOGIN=1` is enabled in the local `.env`.

## Environment variables

- `.env.example` documents a broad environment surface.
- `pnpm check:env-docs` passed.
- `SKIP_ENV_VALIDATION=true` is set locally, which bypasses startup validation.
- Production examples exist separately.

## Access control and roles

- Backend uses session auth, role checks, store-scoped roles, and unrestricted checks.
- WebSocket gateway rechecks entitlements periodically.
- Store-scoped roles are defined in auth utilities.
- Policy enforcer is wired into order access and admin probe.
- Exact role coverage and cross-store isolation were not executed in this environment.

## Database and security rules

- No Firestore rules are applicable; PostgreSQL is the durable store.
- Prisma schema includes unique constraints and indexes.
- Payment and payout safety patterns are fail-closed in several areas.
- Push-token ownership has global uniqueness and transfer semantics.

## API validation

- Route validation uses schema validators.
- OpenAPI documents most routes, but two store support-case routes are missing.
- Idempotency and CAS reduce replay and stale-write risk.

## File upload security

- Image module validates raster uploads, re-sniffs bytes, sets `nosniff`, and denies private/proof images.
- Placeholder fallback exists when no bytes are stored.
- No sharp/CDN pipeline is live.

## Rate limiting

- Express rate limiting uses Redis store with memory fallback.
- `RATE_LIMIT_MAX` can be raised for tests.
- Trust proxy is opt-in only, which is correct for spoofing prevention.

## Dependency vulnerabilities

- `pnpm audit --prod --audit-level=high` found 74 vulnerabilities: 9 low, 26 moderate, 39 high.
- Examples: `node-forge` high (RSA PKCS#1 v1.5 forgery) via Expo CLI; `effect` high (ReDoS) via Prisma config.
- CI security workflow blocks high/critical production advisories, but the current local audit fails.

## Authentication weaknesses

- Dev login is enabled locally.
- OTP HMAC secret must be replaced with a strong local value.
- Cookie/DPoP/session implementation should be independently reviewed.
- No production MFA or passkey module is live (passkey package was removed).

## Audit logging

- Order events provide an audit trail for order transitions.
- Webhook and payment paths have idempotency and audit repair patterns.
- Support case timelines expose authoritative order events.
- Full security audit logging coverage was not measured.

## Security score: 62/100 (provisional)

Rationale: good security workflow and fail-closed patterns, but dependency advisories, local dev-login enablement, placeholder secrets, and unverified role isolation reduce confidence.<|end|><|start|>write to=assistant<|channel|>analysis<|message|>Created file successfully: docs/audit/monorepo-health-assessment-2026-11-21/SECURITY_HEALTH.md