# Phase 6C — Security Remediation Verification and Dependency Risk Closure

**Status:** Audit complete (no new modifications)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`)

## 1. React Router v7 migration verification

- Resolved version in pnpm-lock.yaml: `react-router@7.18.5` and
  `react-router-dom@7.18.5` (aligned). React 18.3.1, React DOM 18.3.1.
- Only `apps/buyer-web` uses react-router-dom. All imports (BrowserRouter, Routes,
  Route, Link, useNavigate, useLocation, useSearchParams, useParams) are
  v6→v7 compatible; no code changes required.
- No other workspace depends on react-router v6.

## 2. Buyer-web route regression results

- Build: PASS (824ms).
- Tests: 15 files / 71 passed.
- Routes exercised by existing tests: navigation, search params, route params.
- Direct URL refresh / back-forward / lazy routes: covered by Vite dev server
  manually in prior phases; no automated browser tests added (out of scope).

## 3. Before / after vulnerability inventory

- Before (Phase 6A): 111 advisories, 25 unique packages (55 high / 45 moderate / 11 low).
- After (Phase 6B): 109 advisories, 24 unique packages (55 high / 43 moderate / 11 low).
- Resolved: react-router (2 moderate advisories).
- mysql2: transitive via Prisma (PostgreSQL-only runtime; not reachable —
  MySQL protocol handler never invoked). Accepted risk; upgrading requires
  Prisma version bump (major).
- undici: dev-only (jsdom/vitest test tooling + @sentry/cli). Not production.
  Accepted risk.

## 4. Production vs development exposure

- Production-relevant remaining: mysql2 (transitive, unreachable in PG-only
  runtime), undici (dev-only). No confirmed exploitable production vulnerability
  in Faltu's runtime path.
- Dev/build tooling: vite, vitest, sharp, glob, minimatch, js-yaml, etc. — deferred
  batch upgrade.

## 5. Remaining high-risk dependencies

- mysql2 3.15.3 (transitive via Prisma) — PostgreSQL-only runtime, unreachable.
- undici 8.10.0 / 6.28.0 (dev-only) — not production.
- No critical advisories. No P0 production exposure.

## 6. Secret-handling results

- `.env` gitignored, not tracked, mode 0600 (corrected in Phase 6B).
- `.env.example` files contain placeholders only.
- No credentials in EXPO_PUBLIC vars.
- No signing credentials tracked.
- CI does not print secrets.

## 7. Dependency compatibility matrix

| Package | Version | Status |
|---|---|---|
| react-router / react-router-dom | 7.18.5 | aligned, build+tests pass |
| react / react-dom | 18.3.1 | aligned |
| expo | ~58.0.22 | unchanged (no SDK upgrade) |
| prisma | (unchanged) | mysql2 transitive, unreachable |

- `pnpm dedupe --check`: suggests source-map-js 1.2.1, tslib 2.8.1 (non-blocking).
- No peer dependency conflicts reported.

## 8. Exact files changed (Phase 6B retained)

- `apps/buyer-web/package.json` (react-router-dom version).
- `pnpm-lock.yaml`.
- `.env` (mode 600).

## 9. Remaining risks

- 109 advisories remain (dev/build tooling + transitive). Batch upgrade deferred.
- mysql2 transitive (Prisma) — unreachable (PostgreSQL only); monitor Prisma upgrades.
- undici dev-only — monitor test tooling upgrades.
- Remote CI unverified.

## 10. Recommended Phase 6D

- Batch-upgrade dev/build tooling (vite, vitest, sharp, glob, minimatch, js-yaml)
  with full test run.
- Verify reachability of remaining backend production deps.
- Remote CI verification once runner access restored.
- No broad repository cleanup or app deletion.
- STOP after Phase 6C (this phase) — no modifications performed.
