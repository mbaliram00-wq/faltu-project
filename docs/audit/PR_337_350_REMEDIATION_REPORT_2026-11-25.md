**Status:** Partial

# Consolidated Engineering Report — PRs #337–#350 Remediation

**Date:** 2026-11-25  
**Decision:** NO-GO; no PR is certified merge-ready.  
**Base:** `master@047ffb02adeb9a75c930fd5476c0ae4ddfeb93e6`  
**Reviewed integration heads:** #347 `1f8b375f1094536ed3d2508741a9d7e5c23294f3`; #350 before corrective commits `103f9c19776af8cfba929af7187807c53a02b2cd`.  
**Corrective source revision:** #350 `cccc1d3e65047e0be1a18fa3cd73617892233e2b`. This report and subsequent documentation-only commits do not certify a later head.

## 1. Corrections to the earlier report

- The two integration branches diverged from `8d0409ed95e1f443d516791f081dbad1c8b87265`; at the reviewed heads #347 had seven unique commits and #350 had five. Neither was a proven replacement for the other.
- #350 had excluded `NetworkBanner.test.tsx` from the TSX gate. The earlier report did not demonstrate that a separate Babel run executed it. Passing the reduced suite was not full coverage.
- Claims that all other PRs were superseded with verified equivalents were unsupported. Changed-file overlap and matching sampled blobs are source evidence, not complete patch equivalence or runtime evidence.
- Keep all 14 PRs open and draft. Do not close or merge on this report.

## 2. Corrective changes applied to #350

| Commit | Change | Evidence |
| --- | --- | --- |
| `bdfc74552fdd5fa6b506567bef9a36ca6d61aee0` | Port #347's React Native host-mocked NetworkBanner test, preserving retry and slow/unreachable assertions and adding accessibility and online/no-handler cases | Blob matches #347 at review |
| `7a410f6dc07fd53e2701e0a71c288a4d3ad6423f` | Remove the NetworkBanner exclusion; restore the complete TSX include pattern and existing worker bound | Blob matches #347 at review |
| `cccc1d3e65047e0be1a18fa3cd73617892233e2b` | Restore the dedicated Redis URL identity check in the WS entitlement integration test | Blob matches #347; `vitest.integration.ts` sets both TEST_REDIS_URL and REDIS_URL to the validated dedicated URL |

Source changes only; the tests have not been executed in this GitHub-only remediation session. No production application logic, money handling, schema, dependency, CI workflow or deployment change.

## 3. Prior local evidence (reported, historical)

The original report at `103f9c1` attributed these local results to the reconciliation worktree starting at `a15ce0be4503149014e791505009ce4c888cb870` with a local test-config change. Raw logs, exact executed tree and exit codes were not independently reproduced in this session.

| Command | Historical reported result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Pass, 14s |
| `pnpm check:monorepo` | Pass; 20 agent profiles |
| `pnpm build:packages` | Pass |
| `pnpm typecheck` | Pass |
| `pnpm test` | 410 files, 4158 passed, 1 skipped |
| `pnpm --filter @faltu/buyer-mobile test:tsx` | 15 files, 139 passed **with NetworkBanner excluded** |
| `pnpm verify` | Not rerun in that pass |
| `pnpm test:integration` | Not executed in that pass |
| Android builds / Maestro | Not executed in that pass |

Master baseline execution was reported without complete command/exit/test diagnostics in that report; reproduce baseline parity before attributing failures to a PR. The prior report attributed the TSX problem to React Native Flow parsing; the host-mock repair is a candidate until executed.

## 4. Integration reconciliation and disposition

Prefer #347 provisionally because it retains the NetworkBanner repair, stricter integration test isolation, Dockerfile changes and CI diagnostic changes. #350's historical report is retained as corrected evidence, not release approval. The checkout YouPI test, supplier session recovery test, test catalog and integration setup script had identical blobs at the two original reviewed heads. The Docker ignore rules overlap; #347 includes repeated exclusion rules. Review the remaining exact differences, including test assertions and Docker builds, before selecting a single final candidate.

| PRs | Disposition |
| --- | --- |
| #337, #339 | Independent agent/audit changes; reconcile overlapping agent directory and #340 standards before separate verification |
| #338 | Independent buyer-mobile city-fee fix; its five changed paths were absent from both integration diffs |
| #340 | Independent documentation; API contract overlap requires reconciliation |
| #341–#346, #348 | Complete changed-file overlap with both integration candidates; verify actual final patches and regression tests |
| #349 | All three paths overlap #347, none overlapped original #350; verify equivalence |
| #347, #350 | Diverged integration candidates; keep draft until final reconciliation and independent review |

Sampled exact blob matches with #347 at the reviewed heads: #341 admin-web manifest, #342 request-observability helper, #343 Redis lease helper, #348 DB guard, #349 CI diagnostic script. Sampled #344 gateway, #345 dispatch service and #346 checkout-idem files differed and require semantic review. This does not certify the complete standalone PRs.

## 5. Release gates and residual blockers

- Latest inspected #350 CI run [45580838202](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45580838202) on `103f9c1` failed with zero steps in the main job; Mobile CI and Security also failed. Prior local report quoted a billing/spending-limit annotation. Issue #54 remains the infrastructure blocker; the zero-step result alone does not establish billing as its cause.
- Run the focused NetworkBanner test, complete TSX suite, supplier recovery and full `pnpm verify` at the final exact SHA, without exclusions or weakened assertions. Capture command, cwd, exit code and raw test counts.
- Run guarded disposable PostgreSQL/Redis integration: pricing, quote replay, duplicate order prevention, reserve/promote/reclaim/release, COD cancellation, dispatch concurrency, tenant entitlement and failure recovery. Do not connect to development or live data.
- Build and smoke-test both backend images; run native Android builds and Maestro on authorized device/emulator. Verify retry and accessibility on real Android; DOM host mocks are not native-device evidence.
- Resolve #54 and verify branch protection/required checks under #154 with owner authorization. Production YouPI remains blocked by #306; COD-only production policy unchanged.
- Independent domain-owner and QA/security review not executed in this session; specialists and local runtime were unavailable. No master update, merge, PR closure or release authorized/performed.

## 6. Prevention

Repair test harness compatibility without skipping affected scenarios. Never infer patch equivalence from changed-file overlap or a subset of identical blobs. Keep prior local results pinned to their actual tested revision and separate them from current source readback. No release acceptance without a complete exact-head gate.

## 7. Follow-up reconciliation (2026-11-25)

The provisional integration candidate is #347, not #350. This file preserves the earlier report from #350 at `d90d45815ac47642698742e6916a64d0aa25ffad` as historical evidence; its corrective commit references describe changes on that branch only.

Compared both heads relative to common ancestor `8d0409ed95e1f443d516791f081dbad1c8b87265`. The following six changed paths now have identical Git blobs on both branches:

- `apps/backend/ws-gateway/src/entitlements.integration.test.ts`
- `apps/buyer-mobile/src/components/NetworkBanner.test.tsx`
- `apps/buyer-mobile/src/domain/checkout-youpi.test.ts`
- `apps/supplier-web/src/session-recovery.test.ts`
- `docs/TEST_CATALOG.md`
- `scripts/setup-integration.ts`

The remaining source differences include #347's stricter frozen Docker builds on Node 24, CI diagnostics and more accurate COD proof comment. #350's Docker ignore file avoids duplicated patterns; both versions contain the same non-comment patterns after deduplication (pending local Docker verification). The corrected report and lesson from #350 are preserved here. This is targeted reconciliation, not a merge of branch histories or a passing runtime gate.

Separately, #337's three architecture-audit changes were incorporated into #339 at `6e6b63ac3ab0abab37b5afaf28c3d28efa4771d1`; agent permissions unchanged. #338 and #340 remain independent candidates. Keep all PRs draft/open until exact-head tests and complete semantic equivalence are demonstrated. No live payment approval or production release.

