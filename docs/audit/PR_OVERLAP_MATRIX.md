# PR Overlap Matrix (Phase 0 Step 4)

**Date:** 2026-11-06 · read-only analysis at local HEAD `a689f6a2` / GitHub default branch `master` (viewer permission: `ADMIN`)

**Status: Implemented**

## 1. Open PRs (all of them — the queue holds exactly three)

| PR | Title | Head | Base | Files | Mergeable | State |
|---|---|---|---|---|---|---|
| #165 | chore: reconcile master divergence (+6 landlocked fixes, evidence) | `a689f6a2` | master | 13 | MERGEABLE | UNSTABLE (CI red → #54) |
| #164 | docs(status): reconcile post-merge verification state | `2c6112b2` | master | 2 | MERGEABLE | UNSTABLE |
| #166 | chore: ignore android .kotlin build cache | `00a831cb` | master | 1 (`.gitignore`) | MERGEABLE | UNSTABLE |

## 2. Direct file overlap between the open PRs

| File pair → | #165 | #164 | #166 |
|---|---|---|---|
| `docs/IMPLEMENTATION_STATUS.md` | touch | touch | — |
| `docs/cleanup/ECOSYSTEM_CLEANUP_PLAN.md` | touch | touch | — |
| `.gitignore` | — | — | touch only |

**#164 vs #165:** both edit the same two docs files. PR #165's body states its docs commit (`a689f6a2`) *folds in and supersedes* #164's reconciliation content (which recorded #161–#163 merged + run #1222 zero-steps evidence). No conflicting-in-intent change: #164 is a strict-subset topic.

**#165 vs #166:** disjoint file sets. No conflict.

**#164 vs #166:** disjoint.

## 3. Recommended merge discipline

1. **Merge #165 first.** It carries the master reconciliation (`b099ba9f` + 6 cherry-picked fixes + docs) — the divergence-eating PR.
2. **Close #164 as superseded** (its full content is in #165's docs commit). Do not merge both; sequential drift of the same two doc files is the only redundancy risk.
3. **Merge #166 independently** — one `.gitignore` line, silences the untracked `apps/restaurant-mobile/android/.kotlin/` pollution.

Expected merge order does not matter for #166; it matters only between #164/#165.

## 4. CI/governance context applying to all three

- GitHub Actions on master is failing **before runner allocation** (zero steps; #54). All three PRs read `UNSTABLE` because of this, not because of conflicts. `mergeable: MERGEABLE` per GitHub API for all three.
- `master.protected = false` (#154); no branch-protection or required-check configuration could be verified (ruleset endpoint 403 without an eligible plan). Global rule stands: never push directly to master; no force-push.
- Therefore none of the three PRs has executed CI evidence — the spec's IMPLEMENTED/TESTED/INTEGRATED/RELEASE-READY separation applies to them as it does to features.

## 5. Branch-level overlap inventory (un-merged remote work)

45+ remote branches carry commits not in `origin/master` (count = `git rev-list --count origin/master..<branch>`). Top entries:

| Count | Branch | Area | Superseded? |
|---|---|---|---|
| 119 | `origin/chore/expo-sdk-58-upgrade` | SDK58 migration | Likely superseded by merged SDK58 family + #92 tracking; verify before touching mobile |
| 75 | `origin/feat/partner-settlement-statement-details` | settlement detail views | Unknown |
| 72 | `origin/fix/buyer-cart-store-replacement-guard-2026-10-30` | buyer cart guard | Unknown |
| 69 | `origin/chore/expo-new-architecture-sdk54` | SDK54 | Superseded by SDK58 line, high confidence |
| 67 | `origin/feat/rider-phase1-photo-proof-2026-10-31` | rider proof | Unknown |
| 63 | `origin/feat/server-authoritative-checkout-quotes-2026-10-30` | checkout trust | Unknown |
| 55 | `origin/fix/integrity-supplier-cumulative-receipts-20261104` | supplier receipts | Likely superseded by #126/#124-adjacent waves; verify |
| 53 | `origin/fix/private-delivery-proof-access-20261103` | image privacy | Likely superseded (merged #152 family); verify |
| 46 | `origin/fix/supplier-receipt-quantity-idempotency-20261104` | receipts | Unknown |
| 37 | `origin/feat/rider-error-localization-2026-10-31` | rider i18n | Partially covered by master `i18n` fix in reconciliation commit |
| 31 | `origin/feat/cod-tender-audit-phase9-2026-11-01` | COD tender | Partially covered (master COD fix); verify remainder |
| 24 | `origin/fix/rider-pickup-handover-input-2026-10-31` | rider handover | Unknown |
| ≤19 | 32 further branches: rider GPS/KYC/shifts (18/16/15 counts), partner push reliability (17), staff mgmt contract (15), ponytail phases 0/2/3/5 (14/12/12/19), webhook lease chain (9), partner-web sync (≤4), security store-scope series (≤10), test-catalog series (≤3) | various | Mostly each has multiple stacked variants — be suspicious of duplicate stacks |

**Rule for Phases 1–8:** before changing any area matching an un-merged branch name above, check both (a) an already-merged equivalent (several `origin/fix/security-*` and webhooks/receipts families appear to have landed via different SHAs: master commits cited in `IMPLEMENTATION_STATUS.md` #151–#163) and (b) the open PR queue (only #164/#165/#166). Never duplicate; prefer superseding-with-citation.

## 6. Local artifacts (untracked, deliberately untouched this phase)

| Path | Meaning |
|---|---|
| `apps/restaurant-mobile/android/.kotlin/` | Kotlin build-analysis cache — exactly the target of PR #166 |
| `qa/restaurant-mobile-2026-11/MATRIX.md` | Partner-app device QA runbook (2026-11-04 branch @ `2d91edca`, device reconnect pending; 22 flows all `PENDING`) — input for Phase 1 rider/partner audits |
