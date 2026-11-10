# Restaurant Partner Menu Recovery Audit — 2026-11-10

**Status:** Partial — targeted menu read, scope and mutation-recovery fixes are implemented in this branch; automated execution and device verification remain open.

## Scope and evidence boundary

Reviewed the restaurant partner mobile and web menu read/write paths on current `master`. This follow-up covers menu reliability and session/outlet safety, not a wholesale visual redesign. It does not add dine-in, table booking, unrelated services, payment/payout workflows or new dependencies.

The earlier PR #180 branch had diverged significantly from current `master`; this follow-up was created from a new branch and the relevant fixes were replayed against the latest source.

## Verified findings and fixes

| Severity | Finding | Fix |
|---|---|---|
| P1 | Mobile product-list failure called `setProducts([])`, falsely turning a transient endpoint failure into a genuinely empty menu. The later overall refresh completion also cleared the shared sync warning even when the menu read failed. | Preserve the last confirmed products for the same authenticated account/outlet, flag menu failure, and do not clear the warning on an otherwise successful refresh. |
| P1 | Mobile menu snapshots were not explicitly scoped by authenticated user, role and outlet when the session/outlet context changed. | Track the products scope and clear catalog data before rendering a different account/role/outlet. The existing session cleanup also clears the scope. |
| P1 | Web menu snapshots had no ownership key and could be reused across user/role/outlet changes. Overlapping refreshes could return out of order. | Key menu state by user + role + outlet and add a request identity fence. Clear menu and add-on cache on scope changes and on sign-out/session expiry. |
| P1 | Web menu read failures were swallowed as an empty array, making an unavailable menu look genuinely empty. | Preserve same-scope last-confirmed menu on transient failure, expose a distinct menu error, and clear stale data on 401/403 or role denial. |
| P2 | A stale web menu remained editable after a refresh failure. | Render the last-confirmed catalog as read-only with explicit stale wording and a Retry control. |
| P1 | Menu mutation handlers lacked `finally`; a rejected add/edit/variant/category request could leave the shared loading state locked. | Add human-readable failure feedback and always release loading. Add-on flow distinguishes an accepted create from a failed follow-up refresh. |

## Changed files

- `apps/restaurant-mobile/App.tsx`
- `apps/restaurant-mobile/src/menu-recovery.test.ts`
- `apps/restaurant-web/src/main.ts`
- `apps/restaurant-web/src/style.css`
- `apps/restaurant-web/src/menu-recovery.test.ts`
- `docs/audit/restaurant-partner-menu-recovery-2026-11-10.md`

## Regression coverage authored

- Mobile: same-scope catalog preservation, session/outlet scoping, warning persistence and session cleanup.
- Web: user/role/outlet scope, request identity fencing, transient versus authorization failure, stale read-only state, retry and mutation loading unlock.

Test files are authored but have not been executed in this session.

## Required verification

This session had GitHub source access but no local shell, package install, browser, Android emulator or physical device. Run after CI runner allocation is restored:

```bash
pnpm --filter @faltu/restaurant-mobile test
pnpm --filter @faltu/restaurant-mobile build
pnpm --filter @faltu/restaurant-web test
pnpm --filter @faltu/restaurant-web build
pnpm verify
```

Manual acceptance:
1. Same-outlet mobile menu refresh fails; last confirmed catalog remains and warning persists until a successful menu read.
2. Change partner account/session and force a menu read failure; previous account catalog must not render.
3. Change web outlet/role and force a slow previous-outlet response; it must not overwrite the current outlet menu.
4. Web same-scope transient failure shows last-confirmed data read-only with a working Retry action.
5. Web 401/403 or role denial clears stale menu and add-on editor state.
6. Sign out/session-expire, then sign in as another partner; no previous menu, add-ons or editor draft remains visible.
7. Reject dish, add-on, variant, category listing and timing writes; controls unlock and UI does not claim success.
8. Let add-on creation succeed but menu refresh fail; copy must distinguish “created, refresh failed” from “not saved”.

## Residual risks

- Order board/settlement/support optional-endpoint failure states and outlet switching still need separate review.
- The older PR #180 contains other changes not included wholesale; review and cherry-pick only after checking each change against current master.
- No production menu data, live store credentials or real customer records were used.
- No tests, builds, browser, TalkBack, Android emulator or field checks have been executed here. Do not treat this branch as release-ready until those gates pass.
