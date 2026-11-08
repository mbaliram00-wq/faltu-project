# Phase 1 Remediation Backlog (authorized-fix queue)

**Head:** `a689f6a2` · This document proposes fixes only. **No source was modified.** Every batch below respects the branch rules: branch off PR #165 de-merged head (`origin/master b099ba9f` + the 6 fixes; local stale master `27769b3a` must NOT be used), no direct master push, no force push.

**Status: Implemented**

---

## Batch 1 — smallest, first (recommended for authorization)

**Fix F1: buyer-web payment-method selector reaches checkout**
- Diff scope: `apps/buyer-web/src/main.ts` one function (`checkoutQuoteOptions`) + one test in `main.test.ts`.
- Change: `paymentMethod: checkoutPaymentMethod === 'cod' ? 'COD' : 'PREPAID'`; UPI/Wallet radio labels keep mapping to PREPAID (upi/wallet keep UI affordance until Phase 2 PSP seam D6).
- Overlap re-check (G, done): open PRs — none touch buyer-web; merged #151–#163 — none touch buyer-web; closest branch `feat/buyer-checkout-cart-trust-2026-10-30` buyer-web diff: 0 `paymentMethod|PREPAID` hits → not superseding. `feat/cod-tender-audit-phase9-*` is module-order-side (merged version already honors tender).
- Tests: regression asserting the outgoing checkout/quote body (`jsdom` harness exists; quote options are pure → table-driven test). Requirement: `pnpm --filter @faltu/buyer-web test` green + coverage floor (15%) holds.
- Acceptance: COD-selected web checkout creates a COD order (no Payment row chase); PREPAID path byte-identical to today; radio selection no longer cosmetic.

## Batch 2 — manifest hygiene (closed, no code change)

**Fix D1: support-mobile explicit deps — CLOSED as not-a-defect.** Batch 2 verification (2026-11-07) showed zero direct imports of the four alleged packages; `SafeAreaView` comes from `react-native` core. Manifest already complete. No manifest/lockfile change. Evidence: `docs/audit/SUPPORT_MOBILE_DEPENDENCY_AUDIT_2026-11-07.md`.

**Fix D4 (decision only):** mark manager/supplier-mobile web-first or commit prebuild — Phase 6 owns the native angle; Phase 1 change = manifest/docs annotation only.

## Batch 3 — small correctness, verify-first

**Fix F2: buyer-web refresh token handling** — inspect `/auth/refresh` + cookie semantics first; either wire `_nextRefresh` or delete the param + document cookie-coverage. One-day cap.
**D3 dark-store mock removal** — delete after a repo-wide import-index proof of zero imports (no `.codegraph/` index for this repo — grep + build log instead). Not Phase 1 (no deletion rule).

## Batch 4 — Phase 2 seeds (needs authorization discussion)

- D6 buyer-web real PSP seam (Razorpay.js) OR explicit "mobile-first checkout" product decision.
- F3 buyer refunds list (needs product call: payments/refunds is currently ops-scoped; buyer-own variant must be server-scoped new route or denied.)
- F5 (partner device QA) + F4 rider branches reconciliation (phase 6/5-own).

## Merge-order guardrails (from PR_OVERLAP_MATRIX)
1. PR #165 lands first (contains master reconciliation + supersession of #164).
2. Close #164 as superseded on #165 merge.
3. PR #166 independent.

## Testing governance for all batches
- Branch from origin master+fixes head; conventional commit bodies; `pnpm verify` locally, recorded failure→lesson ledger per AGENTS.md.
- No "tested" claim without an executed run on the exact SHA; attach output excerpts (no fabrication).
