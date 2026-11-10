# Dark-store Role and Read-recovery Audit — 2026-11-10

**Status:** Partial — high-risk role ownership and native async race fixes are implemented in this branch; broader operational failure states and device verification remain open.

## Scope and source of truth

This audit covers the dark-store partner/manager operations console only. Grocery floor execution belongs to the separate Picker/Packer application. The backend role matrix in `packages/modules/order/src/access.ts` is the authority:

- A dark-store partner may accept a paid order and perform the permitted store/dispatch/return actions, but does not own PICKING / PACKING / PACKED transitions.
- A manager is allowed to accept a paid order (`MANAGER_TO` includes `STORE_ACCEPTED`) and perform manager-specific operations, but does not own PICKING / PACKING / PACKED transitions.
- Only the picker who claimed a PICKING order can update picklist quantities.
- A packer can seal eligible claimed work through the dedicated floor workflow.

The separate `apps/picker-mobile` README describes the picker/packer app as the floor tool and the picklist API as server-owned. This console is not a second floor editor.

## Verified findings and changes

| Severity | Finding on current master | Change |
|---|---|---|
| P1 | Native manager/partner order cards and detail exposed Start picking / Mark packing / Mark packed actions despite backend role ownership. | Removed floor transitions. Order cards show read-only stage guidance; order details explain that the dedicated Picker/Packer app owns floor work. |
| P1 | Native manager/partner order detail exposed +/- buttons calling picker-only `setPickItemPickedQty`. | Removed direct writes. Render read-only per-line progress from the authoritative picklist. |
| P1 | Native selected-order picklist fetch could finish after selection changed and overwrite the newly selected order's progress. | Added request identity fencing, loading/error states and retry; selection cleanup invalidates late responses. |
| P1 | Native product and catalog search requests could finish out of order, allowing an old query to overwrite a newer query's results. | Added separate request identities for product and catalog searches; stale success/error responses are ignored. |
| P1 | Web manager/partner console rendered Start picking / Mark packed controls. | Removed controls and displayed read-only stage labels. |
| P1 | Web order acceptance visibility did not include the partner role, despite the backend role matrix allowing partner and manager acceptance. | Accept action is visible to partner, manager and admin where the ops surface permits mutations. The manager role was deliberately retained. |

## Regression coverage added

- `apps/dark-store-mobile/src/role-ownership-regression.test.ts` checks the absence of floor writes/actions, manager/partner order acceptance, search request identity and picklist retry/error wiring.
- `apps/dark-store-web/src/role-ownership-regression.test.ts` checks removal of floor transition controls and acceptance visibility for all permitted roles.

These test files are authored in this branch; they have not executed in this session.

## Remaining issues — not silently claimed as fixed

| Severity | Remaining issue | Next action |
|---|---|---|
| P1 | Web refresh converts several optional endpoint failures into empty arrays or null (for example store list, today orders, dispatch queue, riders, notifications and reconciliation). | Add per-section freshness/error state and targeted retry; never show unavailable data as a confirmed empty queue. |
| P1 | Web websocket events trigger a full quiet refresh. | Coalesce event bursts only after confirming event contracts; avoid overlapping expensive refreshes. |
| P2 | Some native/web inventory and store summary sections still have uneven stale/empty/unavailable copy. | Audit section-by-section without altering inventory truth or treating failed reads as zero stock. |
| P2 | Accessibility and low-end device checks remain unverified. | Run TalkBack, large text, permission denied, offline/reconnect, narrow web and low-memory Android paths. |

## Required verification

No local shell, package installation, browser, emulator or physical device was available. Run these commands after CI runner allocation is restored:

```bash
pnpm --filter @faltu/dark-store-mobile test
pnpm --filter @faltu/dark-store-mobile build
pnpm --filter @faltu/dark-store-web test
pnpm --filter @faltu/dark-store-web build
pnpm verify
```

Manual checks:
1. Partner and manager can accept a paid order, subject to current server response and store authorization.
2. Neither partner nor manager sees floor transition or pick quantity controls in native or web ops consoles.
3. Picker/packer floor work remains available only in the dedicated Picker/Packer app.
4. Switch selected orders rapidly while picklist reads are delayed; only the currently selected order's progress may render.
5. Change product/catalog search queries quickly under delayed network; only the newest query result may render.
6. Deny or interrupt the picklist request; the console explains progress is unavailable and retries without inventing zero/complete quantities.

## Boundaries

No API, order-state machine, inventory, payment, authorization, schema, or shared design-token changes were made. No dispatch or picker operation was performed against a live store. No user/operational conversion or speed improvement is claimed without measurement.
