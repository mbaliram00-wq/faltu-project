# Phase 5.5 — Production-Grade Mobile CI Integration

**Status:** Implemented (workflow added; remote CI not executed)
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`, no commits/pushes)

## 1. GitHub Actions architecture

New workflow `.github/workflows/mobile-ci.yml`:
- Triggers: PR (path-filtered) and push to main/master (path-filtered).
- Path filters: `apps/*-mobile/**`, `packages/**`, lockfile, workspace, workflow itself.
  Docs-only changes do not trigger native builds.
- Concurrency: cancel-in-progress only on PRs (not release pushes).
- Three jobs:
  1. `mobile-typecheck-test` — matrix of all 9 apps: `npm run build` + `npm test`.
  2. `mobile-native-build` — matrix of 7 apps with `android/`: Gradle `assembleDebug`
     (JDK 17, temurin), with APK artifact upload (7-day retention).
  3. `mobile-expo-export` — matrix of 2 managed apps (manager, supplier): Expo
     config validation + Android export.
- Reuses existing pnpm cache; no new secrets; no EAS credentials.

## 2. Nine-app mobile CI matrix

| App | Typecheck | Unit tests | Native Gradle | Managed export |
|---|---|---|---|---|---|
| admin-mobile | yes | yes | yes | — |
| buyer-mobile | yes | yes | yes | — |
| dark-store-mobile | yes | yes | yes | — |
| delivery-mobile | yes | yes | yes | — |
| manager-mobile | yes | yes | — | yes |
| picker-mobile | yes | yes | yes | — |
| restaurant-mobile | yes | yes | yes | — |
| supplier-mobile | yes | yes | — | yes |
| support-mobile | yes | yes | yes | — |

## 3. Workflow files created or changed

- `.github/workflows/mobile-ci.yml` (new).

## 4. Build and test results

- Local: all 9 typechecks PASS; unit tests green where present (supplier-mobile
  has no suite → `--passWithNoTests`).
- Native Gradle: 7/7 `assembleDebug` PASS (verified earlier).
- Expo export: 9/9 PASS (verified earlier).
- Remote CI: NOT EXECUTED (no push performed; runner access unverified). YAML
  validated locally. Classified as BLOCKED for remote execution.

## 5. EAS profile decisions

No new EAS profiles created. Rationale: 7 apps lack demonstrated distribution
requirement beyond internal builds; buyer + delivery retain existing profiles.
Profiles to be created only when a release owner is assigned (P2).

## 6. Supplier-mobile coverage

No test suite added (no `src/`, single App.tsx; importing App in vitest fails on
RN syntax without infra). Deferred with evidence (P2). Smoke tests remain a
recommended follow-up.

## 7. Remote runner status

BLOCKED — no push performed (preservation rule) and runner allocation unverified.
Workflow is syntactically valid and follows existing repo conventions.

## 8. CI cost/performance improvements

- Path-aware triggers avoid 9 builds on docs-only changes.
- Matrix `fail-fast: false` so one failure doesn't cancel others.
- Concurrency cancellation on PRs only.
- Gradle cache via setup-java + pnpm cache.
- Artifact retention 7 days.

## 9. Remaining release blockers

P1: 7 apps lack eas.json; delivery simulator profile uses ephemeral tunnel URL;
    no signing config.
P2: supplier-mobile has no tests; device QA blocked; remote mobile CI not run;
    Expo config validation on sampled apps only.
P3: cosmetic inconsistencies.

## 10. Recommended Phase 6

- Run mobile-ci on a real PR to validate remote execution.
- Create EAS profiles for release-classified apps.
- Device QA pass on a real Android device.
- Add supplier-mobile smoke tests (requires test infra).
- Remote CI verification once runner access restored.
- No dependency upgrades, app deletions, or feature work.
