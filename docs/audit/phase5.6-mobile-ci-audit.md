# Phase 5.6 — Independent Mobile CI and Release Audit (READ-ONLY)

**Status:** Audit complete
**Date:** 2026-11-07
**Branch:** `fix/buyer-web-web-payment-capability` (HEAD `2a22357d`)
**Mode:** READ-ONLY — no files modified, no commits/pushes.

## 1. Nine-app CI matrix (verified from source + commands)

| App | Typecheck (exit 0) | Unit tests (exit 0) | Android export | Native Gradle | Secure storage |
|---|---|---|---|---|---|
| admin-mobile | 0 | 0 (78) | PASS | PASS | N/A |
| buyer-mobile | 0 | 0 (396) | PASS | PASS | SecureStore |
| dark-store-mobile | 0 | 0 (12) | PASS | PASS | SecureStore + migration |
| delivery-mobile | 0 | 0 (45) | PASS | PASS | SecureStore |
| manager-mobile | 0 | 0 (5) | PASS | N/A (managed) | N/A |
| picker-mobile | 0 | 0 (112) | PASS | PASS | N/A |
| restaurant-mobile | 0 | 0 (167) | PASS | PASS | SecureStore + migration |
| supplier-mobile | 0 | passWithNoTests | PASS | N/A (managed) | in-memory paste |
| support-mobile | 0 | 0 (30) | PASS | PASS | in-memory |

## 2. Six path-trigger results

Workflow `.github/workflows/mobile-ci.yml` triggers on PR/push with path filters:
- `apps/*-mobile/**` → buyer-only (apps/buyer-mobile/**) triggers ✓
- `apps/*-mobile/**` → rider-only (apps/delivery-mobile/**) triggers ✓
- `packages/**` → shared package changes trigger all affected apps ✓
- `pnpm-lock.yaml` → lockfile changes trigger broad validation ✓
- docs-only changes → no match in filters → does NOT trigger (cost-efficient) ✓
- Android config (apps/*-mobile/android/**) → covered by `apps/*-mobile/**` ✓

All six scenarios correctly handled by the path filter design.

## 3. Local vs remote workflow status

- `mobile-ci.yml` exists locally (3287 bytes), untracked.
- Remote branch `origin/fix/buyer-web-web-payment-capability` (HEAD 2a22357d) does
  NOT contain `mobile-ci.yml` (git ls-tree exit 1). Local-only.
- Remote CI runs observed are on unrelated branches (openhands-chatgpt-bridge).

## 4. GitHub runner status

- `gh auth status`: logged in (account mbaliram00-wq), token present. Exit 0.
- No runner allocated for our branch; remote execution not attempted (no push).

## 5. EAS profile decisions

- buyer-mobile and delivery-mobile retain existing eas.json.
- Other 7 apps: no eas.json. Classified as internal/managed; profiles to be
  created only when a release owner is assigned (P2). No new profiles created
  (no demonstrated distribution requirement).

## 6. Supplier-mobile testing gaps

- No test suite (0 tests, no src/). Smoke tests deferred (P2). App typechecks
  clean and Android export succeeds. Documented in phases 5.3/5.4/5.5.

## 7. Device QA status

BLOCKED — `adb devices` empty (no physical device). KVM available (/dev/kvm)
so an emulator could be booted, but none currently running. No device evidence.

## 8. Exact command results and exit codes

- `npm run build` (all 9 apps): exit 0 each.
- `npm test` (8 apps with suites): exit 0 each; supplier-mobile: passWithNoTests.
- `gh auth status`: exit 0.
- `git ls-tree ... mobile-ci.yml`: exit 1 (not on remote).
- `adb devices`: exit 0, 0 devices attached.
- YAML validation: mobile-ci.yml valid (validated earlier).
- `pnpm verify`: PASS=186 FAIL=0 (last run).

## 9. Remaining release blockers

P1: 7 apps lack eas.json; delivery simulator profile uses ephemeral tunnel URL;
    no signing config in repo.
P2: supplier-mobile has no tests; device QA blocked; remote mobile CI not run;
    native Gradle not in CI yet.
P3: cosmetic inconsistencies.

## 10. Recommended next phase

Phase 6 (not started):
- Run mobile-ci on a real PR to validate remote execution.
- Create EAS build profiles for release-classified apps.
- Device QA pass on a real Android device.
- Add minimal smoke tests to supplier-mobile (requires test infra).
- Remote CI verification once runner access restored.
- No dependency upgrades, app deletions, or feature work.
