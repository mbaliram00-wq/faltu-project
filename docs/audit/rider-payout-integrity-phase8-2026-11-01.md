# Phase 8 — Rider earnings and payout integrity audit

**Date:** 2026-11-01  
**Scope:** Existing rider/partner earnings, weekly settlement, payout creation, clawback lifecycle and PSP reconciliation.  
**Implementation branch:** `fix/payout-clawback-integrity-phase8-2026-11-01`

## Executive result

The repository already has a single payout-settlement module and durable models for weekly settlements, payouts, clawbacks and PSP financial-settlement reports. This phase hardens the existing clawback flow. It does not introduce a second ledger, change earnings policy, calculate new rates, or enable live PSP disbursement.

## Verified code facts

- Rider weekly accrual currently uses a flat `2,500` paisa per delivered assignment. The code itself labels this a placeholder pending an operations rate card. It is not treated as an approved compensation policy by this change.
- The payout service stores amounts as integer paisa and settlement rows are unique by payee, payee type and ISO week.
- Settlement-linked payout creation checks recipient identity, amount against settlement net, settlement READY status and a unique idempotency key.
- Request-supplied Razorpay fund-account IDs are rejected. A trusted server-side beneficiary-to-fund-account binding is not implemented in the inspected path, so live PSP transfer must remain disabled.
- Earnings API is a read-only settlement snapshot. A missing weekly settlement does not mean the rider earned zero; the delivery-app earnings trust helper keeps completed-but-unsettled deliveries separate from settled money.
- Weekly calculation does not overwrite existing READY or PAYOUT_CREATED snapshots. This is an intentional documented snapshot rule, not a live recalculation.
- PSP financial settlement ingestion is keyed by provider and PSP batch ID, compares report-day confirmed payment gross to PSP gross, and records unmatched transaction identifiers when line items are present. Provider-specific settlement-day, net/fee and batch semantics still require confirmation against the actual PSP contract.

## Integrity defect fixed in this phase

The documented payout-reversal policy requires a clawback to originate after a payout has executed, to be deducted from a later payout to the same recipient, and not to rewrite the original paid payout.

Before this phase:
- clawback creation checked only that the original payout existed; it did not require SUCCESS or cap the clawback at the original paid amount;
- clawback application checked only the recipient ID and target balance; it did not require a PENDING target, compare payee type, or protect against a concurrent second claim;
- a SUCCESS/PROCESSING historical payout could therefore be selected as the target and have its amount rewritten.

## Changes in this phase

- Require the original payout to be `SUCCESS` before creating a clawback (`CLAWBACK_ORIGIN_NOT_PAID`).
- Reject a clawback greater than the original payout amount (`CLAWBACK_EXCEEDS_ORIGINAL`).
- Re-check the origin payout remains SUCCESS at apply time.
- Allow application only to a target payout in `PENDING`; PROCESSING, SUCCESS, FAILED and REVERSED targets are rejected (`CLAWBACK_TARGET_NOT_PENDING`).
- Require both `payeeId` and `payeeType` to match between the original and target payouts.
- Use conditional `updateMany` compare-and-set writes for the clawback's PENDING → APPLIED claim and for the pending target adjustment, inside one database transaction. A lost claim or changed target throws and rolls back both writes.
- Keep original payout fields untouched; only a still-pending future payout is adjusted.
- Align the API contract matrix with the actual admin-only `POST /payouts/payout` route.

## Regression coverage added

- origin payout must exist and have SUCCESS status;
- clawback cannot exceed original payout amount;
- ₹10,000 demand-notice boundary and notice-reference persistence;
- target payout must remain PENDING;
- origin payout must remain SUCCESS at application time;
- payee ID and payee type must both match;
- insufficient target amount;
- conditional claim lost to a concurrent retry;
- target payout changed before conditional adjustment.

## Explicit non-goals and release gates

1. **Rate card:** operations/finance must approve the rider compensation rate card and effective dates before replacing the current placeholder. This PR does not change the 2,500-paisa constant.
2. **Beneficiary registry:** live Razorpay payouts remain blocked until verified beneficiary records, fund-account ownership binding, lifecycle controls and PSP integration tests exist.
3. **Earnings snapshot:** no live per-order earning formula was invented. UI must continue distinguishing accrued/settled money from completed deliveries awaiting the weekly batch.
4. **PSP reconciliation:** don't change fee, net or report-date reconciliation math until the provider's report contract and exact transaction identifiers are verified.
5. **Financial controls:** production payout activation requires finance/ops approval, reconciliation evidence, audit retention, maker-checker policy and a controlled PSP sandbox run.

## Verification status

- Changes were written to an isolated branch from `master`.
- GitHub connector source read/write was available.
- This connector session cannot execute the repository's pnpm/Vitest/build commands locally.
- GitHub Actions must validate the PR; results will be reported from the actual run rather than inferred from the added tests.
- Phase 7 PR #80 has an independent coverage-gate failure: `delivery-app` measured 89.6% against a 90% floor. The threshold must not be lowered; that blocker is not hidden or bundled into this payout change.
