# Dark Store and Picker ownership consolidation

**Status:** Proposed — documentation-only decision pack  
**Date:** 2026-10-30  
**Base inspected:** `master` at `e0ee2242ff940defd0a215e29d8bbdc63b79eb14`  
**Scope:** Grocery / quick-commerce dark-store operations only. Restaurant and kitchen workflows are out of scope.

This document records a source-backed consolidation proposal. It does not change production behavior, server permissions, app navigation, or existing sessions. Those changes require the regression coverage and rollout gates below.

## Executive decision

Use **Dark Store Mobile/Web for store management** and **Picker Mobile/Web for floor fulfillment**.

- Dark Store owns order acceptance/decline, store intake, exception oversight, inventory management, receiving/replenishment when supported, dispatch assignment, notifications, and store/business administration.
- Picker owns the single-order floor task: claim/start, scan or explicit line confirmation, picked quantity, short-pick reason, and substitution proposal/application.
- Packer owns the pack/verify actions that the server state machine explicitly assigns to the packer role. The exact `PICKING → PACKING → PACKED` contract must be normalized before implementation.
- Managers may observe floor progress and resolve exceptions. They must not silently become a second picker through the general order-detail screen. If a real operation needs emergency manager picking, add a separately authorized and audited override; do not retain an accidental duplicate path.

Keep both binaries during migration. Do not delete Picker Mobile or remove manager controls until server and UI deny-case tests pass and the operator rollout is verified.

## Evidence: current repository behavior

### FACT — role-aware applications already exist

1. `apps/dark-store-mobile/src/role-surface.ts` maps `picker` to `floor-pick`, `packer` to `floor-pack`, and other roles to `ops`. The ops surface has a distinct tab set and exposes store-level mutations.
2. `apps/picker-mobile/src/hooks/usePicker.ts` explicitly accepts only `picker` and `packer` roles. It refuses other roles after resolving `api.me()`.
3. `apps/picker-mobile/src/screens/QueueScreen.tsx` and `PickingScreen.tsx` implement a dedicated floor queue and order/line workflow. `apps/picker-mobile/README.md` documents server-owned pick progress, scan confirmation, and picker/packer boundaries.
4. Both `apps/picker-mobile` and `apps/picker-web` exist as floor workflow surfaces. Dark-store has separate mobile and web consoles.

### FACT — floor mutations are duplicated in Dark Store Mobile

In `apps/dark-store-mobile/App.tsx`:

- The order-card CTA exposes `STORE_ACCEPTED → PICKING`, `PICKING → PACKING`, and `PACKING → PACKED` without consistently gating those actions behind `opsMutations`.
- The order-detail screen exposes `Start picking` for `STORE_ACCEPTED` and `Mark packed` for `PICKING`.
- The detail screen renders per-line picked-quantity steppers from `api.setPickItemPickedQty()` and substitution actions while an order is `PICKING`.
- The list-card and detail-screen progression differ: the card path includes `PACKING`; the detail path can advance directly from `PICKING` to `PACKED`. That is a state-contract inconsistency, not just a visual difference.

This means the dedicated Picker application is not currently the only floor mutation surface.

### FACT — backend permissions also allow overlap

In `packages/modules/order/src/access.ts`:

- `PARTNER_TO` includes `PICKING`, `PACKING`, and `PACKED`.
- `MANAGER_TO` includes `PICKING`, `PACKING`, and `PACKED`.
- `PICKER_TO` includes `PICKING`, `PACKING`, and `PACKED`.
- `PACKER_TO` includes `PACKING` and `PACKED`.

The picklist API contract in `docs/API.md` also lists `partner` and `manager` among the roles allowed to read/update per-line picked quantity. Therefore hiding buttons in a client alone would not establish a role boundary.

### FACT — security boundaries exist and must be preserved

- Store-scoped order reads/mutations use `canAccessOrderSecure` and active staff / partner ownership checks in `packages/modules/order/src/access.ts`.
- The repository already contains role-surface tests at `apps/dark-store-mobile/src/role-surface.test.ts`.
- WebSocket store-scoping and entitlement revocation are under active review in PR #56. Do not duplicate or weaken those authorization changes in this workstream.

### UNKNOWN — live operation and staffing policy

- Whether every launched store has a distinct picker and packer on every shift.
- Whether managers are intentionally expected to pick/pack during staffing gaps.
- Whether a manager floor override is contractually required, and which permission/audit fields it must use.
- Whether production operators currently use Dark Store Mobile for floor mutations or have migrated to Picker Mobile.
- Swiggy's private role grants, exception override rules, picker assignment algorithm, and internal dispatch implementation remain unknown. Static artifacts in this repository do not prove those internals.

## Proposed ownership matrix

This is the target to review and implement, not a claim about current enforcement.

| Capability | Partner / manager (Dark Store) | Picker | Packer |
|---|---|---|---|
| View store-level order board | Yes | No; assigned/claimable floor queue only | No; pack-ready queue only |
| Accept or decline before dispatch | Yes, subject to state machine | No | No |
| Start/claim a pick | No | Yes, server-enforced claim | No |
| Read the claimed order and picklist | Read-only operational view | Yes | Only the pack task/data required |
| Scan and confirm picked quantity | No | Yes | No |
| Record short/damaged/expired line reason | Review and resolve exception | Yes, with server validation | Only pack/QC issue if separately modelled |
| Propose/apply substitution | Review exception; no silent line mutation | Yes, constrained and server-authoritative | No |
| Pack / verify / mark packed | No, except a separately audited override if approved | Only where policy explicitly assigns it | Yes, via canonical pack transition |
| Store intake, pause/resume, open/close | Yes | No | No |
| Count, reconcile and adjust inventory | Authorized manager/partner | Read-only stock context unless explicitly granted | Read-only stock context |
| Dispatch assignment and handover | Yes, after server confirms packed/dispatchable | No | No |
| Earnings/settlement administration | Authorized partner/finance role only | No | No |

### State ownership

The target lifecycle ownership is:

1. Partner/manager accepts a paid order.
2. Picker claims the accepted order; the server owns the assignment lock and rejects a competing claim.
3. Picker updates line progress using server-owned absolute `pickedQty` values and explicit short-pick reasons. A retry must not increment a quantity twice.
4. Packer completes the server-defined pack/verification transition. The exact intermediate status sequence must be identical in mobile, web, and backend tests.
5. Manager/partner dispatches only after the server reports a dispatchable packed state.

No client may invent a state, infer successful mutation from a toast, or carry forward local picked progress after a crash/offline period.

## Required migration work

### Phase 0 — contract and test baseline

- Treat this document as a proposed target; resolve the manager fallback policy before changing access rules.
- Add/extend table-driven tests for `canRequestTransition`, picklist read/write authorization, `pickerId` locking, packer-only pack transitions, store scoping, and stale order versions.
- Add UI tests proving the operations console cannot expose floor mutations after the policy changes.
- Record current flows and affected role counts before rollout. Preserve a manager fallback only if it is an explicit product requirement with an auditable permission.

### Phase 1 — server is the boundary

If the ownership matrix is accepted:

- Restrict `partner` / `manager` generic order transitions from `PICKING`, `PACKING`, and `PACKED` unless the actor has a separately modelled override permission.
- Restrict picklist line writes to the assigned picker/floor actor (plus tightly scoped admin/support repair tooling if required). A store-wide manager token must not be enough to mutate a picker-owned line.
- Keep `canAccessOrderSecure`, partner ownership, active Staff assignment checks, store scope, version/CAS checks, and audit events.
- Verify the lock is acquired atomically and that a failed/expired claim cannot strand the order.
- Do not add an override endpoint or permission by implication. It needs an owner, reason code, actor attribution, and dedicated allow/deny tests.

### Phase 1 implementation status — server boundary added on this branch

The backend slice is now implemented in source:

- `PARTNER_TO` and `MANAGER_TO` no longer include `PICKING`, `PACKING`, or `PACKED`; store acceptance/cancellation and the other existing manager operations remain governed by the state machine.
- `PATCH /orders/:id/picklist/item` now requires an authenticated `picker`, an order still in `PICKING`, and `Order.pickerId === user.sub`.
- `GET /orders/:id/substitute-candidates` and `POST /orders/:id/substitute` require the same claimed picker in the service layer; another picker from the same store cannot view candidate prices or mutate the order.
- Packer can use the permitted pack transition only after a picker claim exists (`Order.pickerId` is non-null); it cannot pack an unclaimed order, claim a pick, or rewrite per-line picked quantities.
- Unit and route-level regression tests cover manager/partner transition denial, packer start/pack boundaries, denied non-picker line writes, assigned-picker success, wrong-picker denial, substitution candidate disclosure denial, substitution write denial, and writes after the order leaves `PICKING`.
- API, OpenAPI, authorization, dark-store spec, and test-catalog docs are aligned.

**Verification remains pending:** this GitHub connector cannot execute Vitest, the Postgres/Redis suite, or `pnpm verify`. The new code/tests are not marked as passing until CI actually executes them on this branch.

### Phase 2 implementation status — Dark Store UI is read-only for floor work

Implemented on this branch:

- Dark Store Mobile no longer renders the floor queue's start/pick/pack actions, line quantity steppers, or substitution controls.
- Its order detail retains server-reported per-line progress as read-only information and points floor operators to Faltu Picker.
- Dark Store Web no longer renders or binds `data-pick` / `data-pack` actions; order rows show a Picker app handoff label for floor states.
- Both Dark Store consoles retain manager operations: paid-order acceptance/decline where permitted, store intake, inventory, notifications and dispatch.
- Mobile handoff copy is available in English, Hindi and Bhojpuri.
- Picker Mobile/Web remain the floor mutation surfaces; neither was removed or renamed.

**UI verification pending:** no TypeScript build, browser run, Maestro test or physical Android test has executed from this connector.

### Phase 2 — UI ownership

- Dark Store Mobile/Web: retain order visibility, accept/decline, store intake, inventory, exceptions, and dispatch. Remove floor CTAs, pick quantity steppers, and substitution writes only after the server boundary is live.
- Picker Mobile/Web: become the only normal floor mutation surfaces. Preserve server picklist progress, camera/typed GTIN fallback, wrong-SKU rejection, constrained substitutions, offline/stale freshness states, and explicit pack-shortfall confirmation.
- Align list-card and detail actions against one shared state/role policy. Do not maintain separate hand-written transition maps in each app.
- Keep the order timeline and manager visibility read-only where appropriate.

### Phase 3 — controlled rollout

- Keep the old path available behind a temporary, server-controlled rollout flag only if required for an orderly migration; do not trust a client flag as authorization.
- Pilot with one store and named picker/packer accounts.
- Compare rejected floor writes, unclaimed orders, pick completion, short-pick rates, packing delay, and support contacts.
- Remove the legacy manager floor path only after the pilot, role coverage, and regression gate pass.
- Do not rename packages or delete app binaries as part of this PR.

## Acceptance criteria for the implementation PR

### Authorization and lifecycle

- Partner/manager can accept/decline only where the order state machine permits; cannot start a pick or write picklist lines under the target policy.
- Picker can claim only a store-scoped eligible order; a second picker receives a conflict and cannot progress it.
- Packer cannot claim/start picking; can perform only the server-approved pack action.
- Wrong-store, inactive staff, stale session, and revoked ownership are denied server-side.
- Unauthorized picklist writes and transitions return the documented 403/404/409 behavior without mutating order or stock state.
- Emergency manager override, if approved, is separately authorized, reason-coded, attributed, and audited.

### UX and reliability

- Dark Store screens have truthful read-only floor status and actionable exception links.
- Picker and packer see only the tasks allowed for their job; empty, loading, stale, offline, permission-denied, and conflict states are explicit.
- No optimistic progress survives a failed server write. Reconnect reloads server picklist and lock state.
- All interactive controls are reachable with TalkBack, target sizes are usable on low-end Android, and text scaling does not clip the primary action.
- Hindi and Bhojpuri operator copy is complete for the changed workflow; no fallback to untranslated raw enum values.
- Web and mobile use the same state/permission contract.

### Verification

- Unit tests: role transition matrix, picklist write authorization, queue filtering, action mapping, short-pick and duplicate-line progress.
- Integration tests: two pickers racing for one order; cross-store/inactive staff denial; manager floor-write denial; server-side line progress after app restart; packer-only pack action; stale-version conflict and retry safety.
- E2E: partner accepts → picker claims and picks → packer verifies/packs → manager dispatches; include offline/reconnect, wrong barcode, shortage/substitution, and revoked session.
- Run `pnpm verify`, `pnpm test:integration`, relevant Maestro mobile flows, `dark-store-web` and `picker-web` builds, and physical Android validation. Capture exact commands and results.
- Keep the implementation PR draft until all required checks execute on its current head. A runner-allocation failure with zero steps is a CI infrastructure blocker, not a code pass or source-test failure.

## Evidence and limits

The Swiggy static research pack in `docs/research/swiggy-ecosystem/DARK_STORE_FULFILMENT.md` records observed Android package/component evidence and separately labels inferences and unknowns. It describes barcode activity, attendance/shift artifacts, picking/packing tokens, and QC photo assets. It does not prove the complete live operator sequence, private APIs, or internal role permissions.

The Faltu facts above were checked against the current GitHub source and documentation at the base commit stated at the top. This connector can inspect and write repository files but cannot execute the monorepo, database-backed tests, Android builds, or physical-device flows. No runtime or CI pass is claimed by this document-only change.
