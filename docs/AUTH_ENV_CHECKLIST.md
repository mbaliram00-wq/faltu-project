# Authentication Environment Checklist

**Status:** Partial (audit reference)


## Required for all environments

| Variable | Required | Notes |
|---|---|---|
| `OTP_HMAC_SECRET` | Yes (≥32 chars) | HS256 signing key. Never commit real values. |
| `DATABASE_URL` | Yes | Postgres connection string. |
| `REDIS_URL` | Yes | Redis for OTP, rate limits, sessions. |
| `NODE_ENV` | Yes | `development`, `test`, or `production`. |
| `RATE_LIMIT_MAX` | No (default 200) | Global rate limit per minute. |

## Required for production

| Variable | Required | Notes |
|---|---|---|
| `AUTH_DEV_LOGIN` | Must be `0` | Dev-login is local-development-only; test, staging and production must keep it disabled. |
| `CORS_ORIGINS` | Yes (no wildcards) | Comma-separated list of trusted origins. |
| `SMS_WEBHOOK_URL` | Yes for OTP | Generic SMS gateway webhook. Without it, OTPs are logged to console only. |
| `PAYMENT_WEBHOOK_SECRET` | Yes (≠ dev default) | Payment webhook HMAC secret. |
| `TRUST_PROXY` | Set if behind proxy | `1` only when verified reverse proxy fronts the monolith. |

## Optional

| Variable | Notes |
|---|---|
| `SMS_API_KEY` | Not currently used (webhook-only SMS). |
| `SMS_PROVIDER_URL` | Not currently used. |
| `SMS_SENDER_ID` | Not currently used. |
| `FCM_SERVICE_ACCOUNT` | Push notifications (best-effort). |
| `EMAIL_WEBHOOK_URL` | Email provider webhook. |
| `RAZORPAY_KEY_ID` | Real PSP (optional, dev fallback exists). |
| `RAZORPAY_KEY_SECRET` | Real PSP (optional). |
| `RAZORPAY_WEBHOOK_SECRET` | Real PSP webhook. |

## Pre-deployment verification

1. `NODE_ENV=production`
2. `AUTH_DEV_LOGIN=0`
3. `OTP_HMAC_SECRET` ≥ 32 characters, not the dev default
4. `CORS_ORIGINS` contains no wildcards
5. `SMS_WEBHOOK_URL` configured and reachable
6. `PAYMENT_WEBHOOK_SECRET` ≠ `dev-webhook-secret-change-me`
7. Redis reachable
8. Postgres reachable with migrated schema
9. Seed data applied (active Staff rows for store-scoped roles)
10. `pnpm check:monorepo` passes
11. `pnpm test:integration` passes with real DB/Redis