# Restaurant Partner Menu Recovery Audit — 2026-11-10

**Status:** Partial — targeted menu failure/recovery fixes implemented in a follow-up branch; runtime and device verification remain open.

## Scope

Reviewed the restaurant partner mobile and web menu read/write paths on current `master`, preserving the product boundary of restaurant ordering and delivery only. This follow-up does not add dine-in, table booking, ads, payments, payout, onboarding or unrelated workflows.

The earlier draft PR #180 is based on a branch substantially behind current `master`. This follow-up was created from current master rather than appending fixes to that stale branch.

## Verified source findings

| Severity | Finding | Fix |
|---|---|---|
| P1 | Mobile product-list failure was converted to `setProducts([])`; the successful completion of other dashboard requests then unconditionally cleared `syncIssue`, hiding the menu failure. | Preserve the current account's last confirmed products; set a menu-read failure flag; clear the shared sync warning only when the menu read also succeeds. |
| P1 | Web menu snapshots were global in memory and could be reused across user/role/outlet changes. A later failed catalog read could render the prior outlet's menu, or an unauthorized stale catalog. | Key snapshot ownership by user + role + outlet; clear on scope change and on 401/403; retain same-scope data only for transient failures. |
| P1 | Web menu refresh failures were swallowed as an empty list, so a network/permission error could masquerade as a genuinely empty menu. | Preserve same-scope last confirmed data on transient failure and keep an explicit error state; rethrow to the caller for recovery feedback. |
| P2 | A stale menu could remain editable after refresh failure. | Show the last confirmed catalog as read-only, explain the data may be stale, and provide a retry action. |
| P1 | Several menu write handlers had no `finally`; rejected requests could leave the shared loading state locked. | Add `finally` reset/error feedback for dish, add-on, variant and category operations; distinguish “write saved but refresh failed” for add-on creation. |

## Files changed

- `apps/restaurant-mobile/App.tsx`
- `apps/restaurant-mobile/src/menu-recovery.test.ts`
- `apps/restaurant-web/src/main.ts`
- `apps/restaurant-web/src/style.css`
- `apps/restaurant-web/src/menu-recovery.test.ts`
- `docs/audit/restaurant-partner-menu-recovery-2026-11-10.md`

## Verification

Source review only. The tests were authored but not executed. No pnpm build/test, browser run, Android emulator, TalkBack or physical-device validation was available in this GitHub-only session.

Required commands after CI runner recovery:

```bash
pnpm --filter @faltu/restaurant-mobile test
pnpm --filter @faltu/restaurant-mobile build
pnpm --filter @faltu/restaurant-web test
pnpm --filter @faltu/restaurant-web build
pnpm verify
```

Manual acceptance must cover:
1. Same-outlet mobile menu refresh fails while online/offline; last confirmed products remain and the warning remains visible until a successful catalog refresh.
2. Switch outlet/account and force the next menu read to fail; previous outlet products must not be rendered.
3. Web catalog refresh failure with existing same-outlet menu; show a read-only stale snapshot and a working retry.
4. Switch outlet or role; old catalog disappears before the new outlet/role read completes.
5. Force a 401/403; no stale catalog remains visible or editable.
6. Reject add-on, variant, dish, category-listed and category-timing writes; loading controls re-enable and error copy does not claim the mutation succeeded.
7. Let a create-add-on request succeed but its follow-up menu read fail; show that the add-on may have been saved while the catalog refresh is unconfirmed.

## Residual risks

- Full order-board sync, outlet-selection and optional endpoint failure semantics are not audited here.
- The wider PR #180 changes are not included wholesale: its branch is substantially behind master and needs re-review/cherry-pick decisions file by file.
- No production menu data or live store credentials were used.
- The workflow cannot be considered release-ready until app-specific tests/builds and manual outlet-switch/device checks pass.
