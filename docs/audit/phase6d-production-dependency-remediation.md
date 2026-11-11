# Phase 6D — Production Dependency Security Remediation

**Status:** Audit complete (no new modifications; accepted risks documented)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`)

## 1. Fresh vulnerability inventory

- 109 advisories, 24 unique packages.
- Severity: 55 high / 43 moderate / 11 low. No critical.

## 2. Production vs development exposure

- Production-relevant: mysql2 (transitive via Prisma, PostgreSQL-only runtime →
  unreachable), undici (dev-only via jsdom/vitest + @sentry/cli).
- No confirmed exploitable production vulnerability in Faltu's runtime path.
- Remaining advisories are dev/build tooling (vite, vitest, sharp, glob, minimatch,
  js-yaml, @xmldom/xmldom, postcss, source-map-js, deepmerge-ts) and transitive
  dev dependencies.

## 3. Packages remediated

- Phase 6B: react-router-dom 6→7.18.5 (2 moderate advisories resolved).
- Phase 6D: no new changes (no reachable production P1 fix without major upgrades).

## 4. Before / after advisory counts

- Phase 6A: 111 advisories / 25 packages (55 high / 45 moderate / 11 low).
- Phase 6B: 109 / 24 (55 / 43 / 11).
- Phase 6D: 109 / 24 (unchanged — no new remediation; accepted risks documented).

## 5. Actual production risk reduction

- react-router (buyer-web): 2 moderate advisories eliminated.
- mysql2: unreachable (PostgreSQL-only). Mitigation: monitor Prisma upgrades.
- undici: dev-only. Mitigation: monitor test tooling upgrades.
- No critical production exposure. No P0.

## 6. Workspace compatibility results

- buyer-web build + 71 tests: PASS.
- Root typecheck: PASS; lint: 0 errors; unit: 3275 passed (1 skipped).
- Integration: 152/152. verify: PASS=186 (last successful run).

## 7. Security regression tests

- Existing webhook auth tests (constant-time HMAC, dedicated Razorpay secret).
- Order/payment idempotency tests (integration).
- No new tests added in 6D (audit-only).

## 8. Android and web build results

- Web (buyer-web): PASS.
- Mobile: 9/9 typecheck PASS, 9/9 Android export PASS, 7/7 native Gradle PASS
  (from Phase 5.3).

## 9. Remaining accepted risks

- 109 advisories (dev/build tooling + transitive). Batch upgrade deferred.
- mysql2 transitive (Prisma, PostgreSQL-only runtime) — monitor Prisma.
- undici dev-only (jsdom/vitest + @sentry/cli) — monitor test tooling.
- Remote CI unverified.

## 10. Updated security scorecard

- Critical production exposure: 0.
- High production exposure: 0 (mysql2 unreachable, undici dev-only).
- Moderate production exposure: 0 (react-router fixed).
- Dev/build tooling: 109 advisories (accepted, deferred).
- `.env` mode: 0600 (secured).

## 11. Recommended Phase 6E

- Batch-upgrade dev/build tooling (vite, vitest, sharp, glob, minimatch, js-yaml)
  with full test run.
- Verify reachability of remaining backend production deps.
- Remote CI verification once runner access restored.
- No broad repository cleanup or app deletion.
- STOP after Phase 6D (this phase) — no modifications performed.
