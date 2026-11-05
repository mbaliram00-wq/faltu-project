# Phase 6 — Duplicate Implementation Audit

**Audit date:** 2026-11-05  
**Base:** `master` at `5490edae577d51c457a935b0632a4563fd7ddb2c`  
**Scope:** Focused source search for repeated action-safety descriptors and common formatting/error helpers across app workspaces. This is a repository-source audit, not a runtime or local build verification.

## Executive result

Do not perform a broad shared-helper extraction in this slice. The clearest repeated code is the action-safety descriptor family in Admin, Support, and Picker apps. Although the files share a shape and a small helper, their action sets and safety wording encode different operational contracts. Blindly centralizing them risks erasing important role-specific behavior and, in a few places, stale or contradictory financial copy.

The safe next step is a separately scoped correctness review of action semantics and their call sites, followed by a shared primitive only if its contract is genuinely identical. No application source was changed by this audit.

## Evidence

### 1. Admin action-safety descriptors

- `apps/admin-mobile/src/lib/action-safety.ts`
- `apps/admin-web/src/lib/action-safety.ts`

Both define `AdminActionKind`, `ActionImpact`, `actionImpact()`, and `shortTarget()`. They are not drop-in equivalents:

- Mobile adds `REJECT_RETURN`, `AUTO_ASSIGN`, `ASSIGN_RIDER`, `RESTOCK`, `PROMO_ENABLE`, and has an expanded tone model (`safe | important | destructive`) plus an `irreversible` field.
- Web uses a narrower action union and `danger | primary` tone only.
- Cancellation copy differs materially: mobile explicitly says refund confirmation depends on the server-returned payment status; web says captured payment is refunded per policy.
- Payment-refund copy differs: mobile warns that server payment status is not a provider receipt; web states refund through PSP.

**Recommendation:** Keep role/surface action unions separate. Review web cancellation/refund wording against actual API behavior before considering any copy unification. Never let a shared descriptor imply a refund succeeded before provider/server confirmation.

### 2. Support action-safety descriptors

- `apps/support-mobile/src/action-safety.ts`
- `apps/support-web/src/lib/action-safety.ts`

Both define `SupportActionKind`, `ActionImpact`, `actionImpact()`, and `shortTarget()`, with meaningful differences:

- Mobile includes `RESOLVE_CASE` and `REOPEN_CASE`; web includes `FORCE_DELIVERED` and does not include those case actions.
- Return approval copy in both surfaces says the buyer is refunded and stock is restocked. This is a high-impact claim that must be checked against the server operation's actual result and idempotency behavior.
- Web documents that a support ticket/message backend is not currently available; mobile's union includes case actions. This mismatch needs a capability/API audit, not a mechanical refactor.

**Recommendation:** Validate each action against implemented endpoints and server-side authorization. Remove or disable unsupported case actions only after call-site and backend evidence. Keep separate action unions until capabilities align.

### 3. Picker action-safety descriptors

- `apps/picker-mobile/src/lib/action-safety.ts`

Picker has its own action contract: `START_PICK`, `PACK_ORDER`, `PACK_WITH_SHORTFALL`, `APPLY_SUBSTITUTE`, and `RESTOCK`. It intentionally avoids confirmation for per-line quantity changes to protect high-frequency picking UX. This is not interchangeable with Admin or Support confirmation policy.

**Recommendation:** Keep picker-specific friction and copy separate. Any future shared API should expose only a primitive presentation type, not a universal list of business actions or a single confirmation policy.

### 4. Exact repeated helper

All five action-safety files above contain the same `shortTarget(id)` implementation:

```ts
export function shortTarget(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}
```

This is a genuine textual duplicate. However, extracting it into a package creates a dependency and import change across five apps for a tiny pure helper. The operational benefit is negligible unless more shared ID-display behavior is identified.

**Recommendation:** Leave it duplicated for now. Do not add a new package or broaden `@faltu/utils` solely to centralize this function.

### 5. Other helper search results requiring manual equivalence review

Repository code search found:
- `formatCurrency`: one matching function result in `apps/support-mobile/App.tsx`.
- `formatDate`: two matching function results in `apps/support-mobile/src/present.ts` and `apps/support-mobile/App.tsx`.
- `isNetworkError`: one matching function result in `apps/buyer-mobile/src/state/CartProvider.tsx`.
- `getErrorMessage`: no matching function-name result.

These search results do not prove uniqueness across alternate names or implementations. They are not sufficient evidence to extract or delete code.

## Decision

| Candidate | Decision | Reason |
|---|---|---|
| Admin action descriptors | Keep separate; review semantics | Different action coverage and confirmation model |
| Support action descriptors | Keep separate; investigate capability mismatch | Case actions differ and backend capability statement needs validation |
| Picker action descriptors | Keep separate | High-frequency picking UX and shortfall semantics are role-specific |
| `shortTarget` | Defer extraction | Exact duplicate, but trivial; no meaningful cost/quality win yet |
| Formatting/error helpers | No change | Search evidence is incomplete and does not establish equivalence |

## Required next verification

1. Trace every Admin, Support, and Picker action kind to its UI call site and backend endpoint.
2. Verify authorization is enforced server-side; client confirmation is not a security boundary.
3. Verify cancellation, refund, return approval, and settlement outcomes are driven by authoritative server/provider status and are idempotent.
4. Compare Support mobile case actions with actual API capabilities; disable unsupported actions rather than simulate success.
5. Add contract tests around action-to-endpoint mapping and confirmation requirements before any shared refactor.

## Verification limits

- GitHub source files and code-search results were inspected on the default branch.
- No local checkout, package installation, typecheck, unit test, Android build, or device test was run.
- GitHub Actions is currently failing before runner allocation (tracked in Issue #54); that infrastructure failure cannot be treated as a source-code test result.
- This report makes no claim that the listed actions are currently wired correctly or that their server behavior has been verified.
