# Secrets Management

**Last Updated:** 2026-11-16
**Status: Partial** — environment validation and local safety defaults are implemented; a managed production secrets manager and live rotation verification remain deployment tasks.

> **Related:** [ENV.md](./ENV.md) · [SECURITY.md](./SECURITY.md) · [AUTHENTICATION.md](./AUTHENTICATION.md) · [DEPENDENCY_MANAGEMENT.md](./DEPENDENCY_MANAGEMENT.md)

## 1. Secret inventory

| Secret | Used by | Production requirement |
| --- | --- | --- |
| `OTP_HMAC_SECRET` | Monolith OTP hashing | Unique random value, at least 32 characters / 12 distinct characters; HMAC key only, not a JWT signing key. |
| `PAYMENT_WEBHOOK_SECRET` | Faltu shared webhook authentication | Unique random value, at least 32 characters / 12 distinct characters. |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay provider signature verification | Required when Razorpay keys are configured; unique random value, at least 32 characters / 12 distinct characters. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay API authentication | Configure both together with the webhook secret; reject placeholders. The provider-issued key secret must be at least 16 characters / 8 distinct characters. |
| `DATABASE_URL` | Monolith / Prisma | Unique database password; PostgreSQL `sslmode=require`, `verify-ca` or `verify-full`; no loopback host. |
| `REDIS_URL` / `REDIS_FALLBACK_URL` | Session, rate-limit and state storage | `rediss://`, unique password, non-loopback host. |
| `METRICS_TOKEN` / file | Prometheus scrape authentication | Separate high-entropy credential; never share the API/session secret. |
| PSP / SMS / FCM credentials | Payment and messaging providers | Server-side secret manager or protected mount; never an `EXPO_PUBLIC_*` variable. |

## 2. Local development

1. Copy `.env.example` to `.env` and replace the local placeholders.
2. Generate a local OTP secret with `openssl rand -hex 32`.
3. Do not put production credentials in local Compose, tests, screenshots or issue reports.
4. `AUTH_DEV_LOGIN` defaults off. `POST /auth/dev-login` is an isolated local-only bypass; `scripts/mint-token.mjs` additionally requires `NODE_ENV=development` and `ALLOW_DEV_SESSION_MINT=1`.
5. `.dockerignore` excludes `.env.*`, `infra/secrets/`, service-account/credential JSON, private keys and certificates from Docker build contexts.

## 3. CI and release controls

- `.github/workflows/security.yml` runs production dependency auditing, pull-request dependency review, Gitleaks history scanning, Trivy critical image scanning and CycloneDX SBOM generation.
- `.github/dependabot.yml` schedules npm, GitHub Actions and Docker update PRs.
- CI actions are pinned to full commit SHAs.
- CodeQL is conditional on the repository variable `ENABLE_CODEQL=true`; enable it only after confirming the private-repository code-scanning entitlement and workflow permissions.
- CI does not require production credentials. Secret values must never be echoed to logs or artifacts.

## 4. Production injection

Use a managed secrets manager (GCP Secret Manager, AWS Secrets Manager or Vault) or protected orchestrator secret mounts. The committed `.env.production.example` is a template only; replace every `REPLACE_*` value and inject actual credentials outside Git. The repository's Compose file is local development only.

Generate URL-safe hex values (rather than raw base64 containing URL-reserved characters) with `openssl rand -hex 32`. Percent-encode any URL credential that contains reserved characters.

## 5. Rotation procedures

### OTP_HMAC_SECRET

1. Generate a new high-entropy key.
2. Plan a coordinated rotation; existing OTP challenges hashed with the old key will fail after the change.
3. Deploy the same key to every monolith instance and restart atomically.
4. Review OTP failures and re-authentication volume.

### Database / Redis credentials

1. Create a new least-privilege database role or Redis ACL credential.
2. Update the secret manager and TLS connection URL.
3. Roll all consumers; verify readiness and connectivity.
4. Revoke the old credential and inspect authentication logs.

### Suspected leak

1. Revoke/rotate immediately; do not wait for the next release.
2. Review provider access logs, Git history and relevant workflow artifacts.
3. Invalidate affected sessions or webhook secrets and reconcile payment events.
4. Follow the incident runbook and notify affected parties as required.

## 6. Logging

Never log passwords, OTP values, raw access/refresh tokens, webhook signatures, payment credentials or full authorization headers. Keep PII and rider location data out of security artifacts.

## 7. References

- [AUTHENTICATION.md](./AUTHENTICATION.md)
- [SECURITY_RELEASE_GATE.md](./SECURITY_RELEASE_GATE.md)
- [ON_CALL.md](./ON_CALL.md)
