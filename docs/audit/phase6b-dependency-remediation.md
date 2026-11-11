# Phase 6B — Targeted Dependency Vulnerability Remediation

**Status:** Implemented (Batch A: react-router; env hygiene)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)

## 1. Before / after vulnerability counts

- Before: 111 advisories, 25 unique packages (55 high / 45 moderate / 11 low).
- After:  109 advisories, 24 unique packages (55 high / 43 moderate / 11 low).
- Resolved: react-router (2 moderate advisories, CVE-2025-68470 bypass + SSR
  hydration constructor injection) via bump to 7.18.5.
- mysql2: NOT installed in this repo → no action (advisory was not applicable).
- undici: dev-only (jsdom/vitest) → not production; left at current version
  (dev tooling batch deferred).

## 2. Dependency changes by batch

Batch A (P1):
- `apps/buyer-web/package.json`: `react-router-dom` ^6.28.0 → ^7.0.0
  (resolved to 7.18.5). Lockfile updated via `pnpm install`.
- Buyer-web build + 71 tests: PASS.
- `.env` permissions: 664 → 600.

Batch B/C/D: not executed (no further confirmed reachable production P1 fixes;
  dev/build tooling deferred to a separate compatibility assessment).

## 3. Production vs development exposure

- react-router-dom is a production dependency of buyer-web (web app) → fixed.
- mysql2: not present → no exposure.
- undici: dev-only (test tooling) → not production; deferred.
- Remaining 109 advisories: 24 unique packages, mostly dev/build tooling and
  transitive. No critical.

## 4. Exact affected workspaces

- `apps/buyer-web` (react-router-dom bump).
- Root (lockfile + .env mode).

## 5. Compatibility and breaking-change analysis

- react-router v7 is largely API-compatible for the buyer-web usage
  (BrowserRouter, Routes, Route, Link, useNavigate, useLocation, useSearchParams,
  useParams). Build and 71 unit tests pass. No code changes required.

## 6. Test and build results

- buyer-web build: PASS; tests: 15 files / 71 passed.
- Root typecheck: PASS; lint: 0 errors; unit: 3275 passed (1 skipped);
  verify: PASS=186 FAIL=0.

## 7. Remaining accepted risks

- 109 advisories remain (dev/build tooling + transitive). Batch upgrade deferred.
- mysql2 not installed (no action).
- undici dev-only (no production exposure).
- Remote CI unverified (no runner access).

## 8. Files changed

- `apps/buyer-web/package.json` (react-router-dom version).
- `pnpm-lock.yaml` (updated).
- `.env` (mode 600).

## 9. Git status

No commits/pushes. All prior artifacts preserved. Working tree contains the
changes above plus all previous phase changes.

## 10. Recommended Phase 6C

- Batch-upgrade dev/build tooling (vite, vitest, sharp, glob, minimatch, js-yaml)
  with full test run.
- Verify reachability of remaining backend production deps.
- Remote CI verification once runner access restored.
- No broad repository cleanup or app deletion.
