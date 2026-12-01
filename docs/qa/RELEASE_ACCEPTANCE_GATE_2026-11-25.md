# Final Faltu Release Acceptance Gate - 2026-11-25

Status: Partial - mandatory gates NOT all verified; PRs remain draft.
Branch: release/acceptance-20261125
Exact revision (HEAD): d9891889d29151f62070200d67f14982119fbac5
Merge of: PR #347 HEAD 1f8b375f1094536ed3d2508741a9d7e5c23294f3 + PR #350 a15ce0be4503149014e791505009ce4c888cb870
Merge base: 8d0409ed95e1f443d516791f081dbad1c8b87265
PRs (kept draft): #347, #350

## Gates executed

- Frozen dependency install: pnpm install --frozen-lockfile -> exit 0 (PASS)
- Monorepo checks: pnpm check:monorepo -> exit 0 (PASS)
- Unit tests: pnpm test -> exit 0 (410 files, 4158 tests, 1 skipped) (PASS)
- Full verify: pnpm verify -> exit 1 (FAIL at @faltu/buyer-mobile test:tsx: OOM + async-storage module resolution + NetworkBanner SyntaxError)
- Guarded integration tests: pnpm test:integration -> NOT VERIFIED (killed by restart; Prisma transaction timeouts observed)
- Docker build monolith: image faltu-monolith:test present (cached); build interrupted
- Docker build ws-gateway: NOT COMPLETED (killed during node_modules copy)
- Android build: NOT RUN (no emulator/device)
- Physical-device acceptance: NOT RUN
- Pre-push hooks: restored (core.hooksPath=.husky, executable) -> exit 0
- Push: NOT PERFORMED (PRs remain draft)

## Issues investigated

- #54 GitHub Actions runner allocation: zero-step failures (runner_id 0, empty steps, BlobNotFound). Scheduler/runner/billing/policy, not source. NOT passing.
- #154 Branch governance: master.protected=false, no required checks. Governance only; deferred until #54 fixed.
- #306 YouPI-PG: OPEN/BLOCKED. YOUPI_SANDBOX_ENABLED defaults 0; production validation rejects 1. Sandbox-only, COD-only production.

## YouPI / payment posture

- packages/utils/src/env.ts: YOUPI_SANDBOX_ENABLED default 0; production adds issue if set to 1.
- No YouPI OBSERVED_SUCCESS/unsigned callback may set Payment.CONFIRMED; YouPI refunds blocked (YOUPI_REFUND_UNAVAILABLE).
- Production prepaid disabled; COD remains independent tender.

## Residual risks

1. Buyer-mobile TSX gate (18 files) not verified - OOM/transform failures; needs >=8 GiB runner.
2. Integration suite not verified - transaction timeouts; needs disposable DB + Redis on non-default port 6381.
3. Docker ws-gateway image not rebuilt.
4. No Android/physical-device acceptance.
5. CI runner allocation (#54) still broken.

## Rollback instructions

1. Do not merge. Keep PR #347 and #350 draft.
2. Discard release candidate: git branch -D release/acceptance-20261125; reset to origin/integration/architecture-remediation-20261124 (1f8b375f).
3. Revert env/hooks if needed: git config core.hooksPath .husky/_; remove .env TEST_REDIS_URL line.
4. Test DB faltudb_test is disposable; no production data touched. Redis DB 0 on port 6381 integration-only.
5. No production deploy performed.

## Conclusion

Mandatory release gates NOT all verified with evidence. PR #347 and #350 remain draft. Push withheld (no --no-verify; hooks restored for future normal push once gates pass).
