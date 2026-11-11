# Phase 6A — Security and Dependency Exposure Audit (READ-ONLY)

**Status:** Audit complete (no modifications)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`)

## A. Executive security assessment

Backend auth uses HMAC-SHA256 constant-time comparison for webhooks and role-gated
routes (admin/partner/manager/packer). Order ownership and store-scoping are
enforced at route/service layers (auth tests present). No critical credential
exposure found in tracked source. `.env` is gitignored and not tracked.

Dependency posture: 111 advisories across 25 unique packages, all moderate/high/low
(no critical). Majority are transitive dev/build tooling (vite, vitest, sharp,
glob, minimatch) or backend transitive (mysql2, ip-address, fast-uri). None
appear to be directly exploitable in the Faltu runtime path without further review.

## B. Fresh vulnerability inventory (summary)

- 111 advisories, 25 unique packages.
- Severity: 55 high, 45 moderate, 11 low. No critical.
- Packages: @vitest/mocker, @xmldom/xmldom, body-parser, brace-expansion,
  compression, deepmerge-ts, fast-uri, find-my-way, glob, happy-dom, ip-address,
  js-yaml, minimatch, mysql2, nanoid, node-forge, postcss, react-router, sharp,
  source-map-js, undici, valibot, vite, vitest, zod.

## C. Production vs development dependency breakdown

- Production-relevant: mysql2 (backend DB driver — high: auth plugin downgrade),
  undici (Node fetch — high), zod/valibot (validation), body-parser, compression,
  fast-uri, ip-address, nanoid, node-forge, react-router (web).
- Dev/build: vite, vitest, @vitest/mocker, happy-dom, sharp, glob, minimatch,
  brace-expansion, js-yaml, @xmldom/xmldom, postcss, source-map-js, deepmerge-ts.
- Transitive: most are transitive (via expo, prisma, vite, etc.).

## D. Application-by-application security findings

Mobile apps: tokens stored via SecureStore (buyer/delivery/dark-store/restaurant)
with legacy migration; support/admin in-memory. No token logged. Env access
hardened in Phase 5 (direct member access, no optional chaining). No
credentials in EXPO_PUBLIC vars.

## E. Backend authorization assessment

- Auth middleware: expressAuth/requireAuth/requireRole with store-scoped roles.
- Order ownership: enforced at service/route (auth tests present).
- Payment webhook: HMAC-SHA256 constant-time verify + dedicated Razorpay secret
  (shared secret cannot forge Razorpay sig). Idempotency via webhook idempotency.
- Refund authorization: gated by refundAuthorization (actorRole/caseId).
- Rate limiting: express-rate-limit present.
- Error handling: AppError envelope; no raw stack leakage in responses (standard).

## F. Firebase/database security findings

No Firebase/Supabase usage found in this monolith (PostgreSQL + Redis + Prisma).
DB access via Prisma (parameterized) — no raw SQL injection in reviewed code.
Migration integrity guarded by Phase 2.1 chain check.

## G. Secret-handling findings

- `.env` (4018 bytes) is gitignored, mode 664 (group-writable) — minor hygiene;
  recommend 600. Not changed (read-only).
- No tracked secret files (only .env.example, docs/SECRETS_MANAGEMENT.md).
- No credentials in EXPO_PUBLIC vars.
- Signing config references only (no credentials in repo).

## H. P0/P1/P2/P3 remediation matrix

P0: none confirmed (no credential exposure, no auth bypass found).
P1: mysql2 auth-plugin downgrade (backend) — verify reachability; undici
    (backend fetch) — verify version; react-router (web) — client-side.
P2: dev/build dependency advisories (vite/vitest/glob/etc.) — batch upgrade in CI.
P3: .env file mode 664 → 600; documentation.

## I. Dependency upgrade plan with compatibility risks

Group into small batches:
1. Backend production deps (mysql2, undici, nanoid) — verify reachability first.
2. Web frontend (react-router, postcss) — test routing.
3. Dev/build tooling (vite, vitest, sharp, glob, minimatch, js-yaml) — batch.
4. Mobile (expo transitive node-forge) — tied to Expo SDK, do not upgrade
   independently.

Do not run `pnpm audit --fix` blindly.

## J. Recommended Phase 6B execution order

1. Verify reachability of P1 backend deps (mysql2, undici).
2. Patch reachable production deps with targeted version bumps + regression tests.
3. Batch-upgrade dev/build tooling in CI with full test run.
4. Harden .env file permissions in deployment docs.
5. Remote CI verification once runner access restored.

## K. Files/configurations that must remain untouched

- All production database migrations.
- All previous phase audit reports.
- .env (never commit).
- Signing credentials/config.
- Expo SDK version (no upgrade without evidence).
- Backend auth middleware (no changes without test evidence).
