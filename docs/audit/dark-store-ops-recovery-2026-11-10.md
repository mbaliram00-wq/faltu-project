# Dark-store Ops Role and Async Recovery Audit — 2026-11-10

**Status:** Partial — targeted role-parity and native async-read fixes are implemented in this branch; automated execution and device verification remain open.

## Scope and source of truth

This pass covers the dark-store partner/manager operations console. The current master already contains the core floor-ownership correction: the web console has no `data-pick` / `data-pack` actions, the native console has no direct `setPickItemPickedQty` call, and floor progress is shown as read-only. The dedicated Picker/Packer app owns claim, pick quantity, substitution and pack work.

Backend authority was checked in `packages/modules/order/src/access.ts`:

- `PARTNER_TO` includes `STORE_ACCEPTED`, but not picker/packer transitions.
- `MANAGER_TO` includes `STORE_ACCEPTED`, but not picker/packer transitions.
- `PICKER_TO` contains `PICKING`, `PACKING`, `PACKED`; picklist quantity updates additionally require the picker to own the claimed order.
- Admin can perform legal transitions, with the documented delivery-proof exclusions.

This implementation does not add floor capabilities to the ops console.

## Verified findings and changes

| Severity | Finding on current master | Change |
|---|---|---|
| P1 | Mobile order-card and detail acceptance actions allowed partner/admin but omitted manager, even though the backend manager role can transition a paid store order to `STORE_ACCEPTED`. | Align both mobile acceptance gates to partner, manager and admin, while retaining the existing operations-surface gate. |
| P1 | Web dashboard accepted paid orders only for manager/admin but omitted partner; the orders table accepted partner/admin but omitted manager. The fallback copy incorrectly said it awaited a manager. | Align dashboard and orders table to partner, manager and admin. Replace the inaccurate fallback label with neutral “awaiting authorized store acceptance”. |
| P1 | Product search and catalog search applied every result/error unconditionally; a slow earlier query could overwrite a more recent query or a new store/session's list. | Add independent request identities to product and catalog search. Invalidate prior reads on query/store changes and include auth-token changes in effect dependencies. |
| P1 | Picklist read directly called `setPicklist`; changing the selected order while a request was in flight could display the previous order's progress. | Fence results by request identity and selected order/status; invalidate on cleanup and clear progress when leaving the PICKING state. |
| P2 | Picklist failures were silently converted to null, so the UI displayed an ellipsis / generic “unavailable” hint with no action. | Add an explicit loading state, a surfaced error and a focused Retry control. Do not display a fabricated zero or completed quantity. |

## Existing controls verified and preserved

- No `data-pick` or `data-pack` buttons exist in the current web ops source.
- No direct `setPickItemPickedQty` call exists in the current native ops source.
- Native UI already describes the picker/packer handoff and shows read-only stage guidance.
- Existing stage labels (“Waiting for picker”, “Picking in progress”, “Packing in progress”) remain read-only.
- No API, order-state machine, inventory, payment, schema or authorization policy changed.

## Files changed

- `apps/dark-store-mobile/App.tsx`
- `apps/dark-store-mobile/src/ops-ux-regression.test.ts`
- `apps/dark-store-web/src/main.ts`
- `apps/dark-store-web/src/role-acceptance-regression.test.ts`
- `docs/audit/dark-store-ops-recovery-2026-11-10.md`

## Regression coverage authored

- Native acceptance role parity for partner/manager/admin.
- Absence of floor transitions and direct pick quantity mutation in the ops console.
- Search request identity, store/session invalidation and separate query guards.
- Picklist order identity, loading/error states and retry.
- Web dashboard/order-table acceptance role parity and absence of floor-action attributes.

The tests are authored but have not executed in this GitHub-only session.

## Required verification

No local shell, pnpm, browser, Android emulator or physical device was available. After CI runner allocation is restored, run:

```bash
pnpm --filter @faltu/dark-store-mobile test
pnpm --filter @faltu/dark-store-mobile build
pnpm --filter @faltu/dark-store-web test
pnpm --filter @faltu/dark-store-web build
pnpm verify
```

Manual acceptance:
1. Partner, manager and admin can accept a paid store order, subject to current API authorization.
2. Neither partner nor manager can start picking, pack an order or edit picked quantities in the dark-store ops console.
3. Dedicated Picker/Packer claims and performs floor work; ops console only reflects authoritative progress.
4. Rapidly switch selected orders while picklist reads are delayed; only the current PICKING order's progress may render.
5. Change product/catalog queries quickly and switch stores/accounts under latency; only the newest scoped search result may render.
6. Fail the picklist read; display an explicit unavailable message and retry without showing fabricated progress.
7. Leave PICKING or close order detail while the read is pending; its late response must not reappear in the next order.

## Residual risks

- Web optional endpoint failures still need a separate per-section freshness/error audit so unavailable queues are not represented as confirmed empty.
- Socket-event bursts / full refresh coalescing were not changed.
- Inventory section freshness, role-scoped catalog failures, TalkBack, large text and low-end Android behavior remain unverified.
- No tests, builds, web browser runs, emulator checks or physical-device flows were executed here. Keep the PR draft until all relevant automated and manual gates pass.
