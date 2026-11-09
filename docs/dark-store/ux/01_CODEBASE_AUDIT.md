# 01 — Codebase audit (refreshed)

**Status:** Current-code review, partial — 2026-11-10  
**Scope:** Grocery / dark-store manager console and picker/packer floor workflow. Restaurant kitchen workflows are out of scope.  
**Evidence rule:** FACT means verified in the current repository. INFERENCE is a design interpretation. UNKNOWN means the code or public evidence does not establish the answer.

## Current surfaces

| Surface | Current implementation | Evidence |
|---|---|---|
| `apps/dark-store-mobile` | Expo/React Native manager/partner console: dashboard, orders, inventory, catalog, dispatch, supply, earnings, notifications, profile and help. | FACT |
| `apps/dark-store-web` | Vite web operations console: orders, dispatch, stock, store, supply, statements, notifications and audit views. | FACT |
| `apps/picker-mobile` | Separate floor app for picker and packer roles; queue, pick, scan, substitutions, stock and alerts. | FACT |
| API / persistence | Monolith API via `@faltu/api-client`; Firestore is not used by these apps. | FACT |
| Authentication | OTP login helpers are present; native session token is stored in SecureStore, with legacy AsyncStorage migration. | FACT |
| Pick progress | API returns server-owned picklist progress. The backend permits edits only by the picker who owns the order while it is PICKING. | FACT |
| Picker/packer ownership | Picker claims the order; packer can seal only work already claimed by a picker. Partner and manager do not own grocery floor work. | FACT |
| Barcode / shelf | Product barcode and optional location fields are read from catalog; UI must display only returned data and must not invent shelf/bin positions. | FACT |
| Offline policy | Ops surfaces show degraded/stale state and block order/stock mutations after a failed primary refresh. No offline mutation queue is implemented. | FACT |

## Verified role and workflow boundary

The order role matrix in `packages/modules/order/src/access.ts` defines:
- Dark-store partner: accept, dispatch-related legal actions, returns and cancellation according to state machine. Does not own picker/packer floor transitions.
- Manager: manager-specific operational transitions; does not own picker/packer floor transitions.
- Picker: PICKING / PACKING / PACKED transitions as permitted by the state machine; picklist quantity writes require the same picker to own the claimed order.
- Packer: PACKING / PACKED only, and only after a picker claim exists.

The dedicated Picker/Packer app is the floor execution surface. The dark-store mobile and web consoles are monitoring/management surfaces for floor stages. Their order cards may show "Waiting for picker", "Picking in progress" and "Packing in progress"; they must not offer floor transition or pick-quantity write controls.

## Findings addressed in branch `fix/dark-store-floor-ownership-20261110`

| ID | Severity | Finding | Change |
|---|---|---|---|
| DS-01 | P1 | Native ops console exposed Start picking / Mark packed actions even though partner/manager do not own dark-store floor transitions. | Replaced with read-only floor-stage guidance. |
| DS-02 | P1 | Native ops console exposed +/- pick-quantity controls that called the picker-only API directly, bypassing the shared action guard and error handling. | Removed direct picklist writes; display read-only per-line progress. |
| DS-03 | P1 | Web ops console exposed Start picking / Mark packed controls for manager/partner. | Removed controls; show read-only stage labels. |
| DS-04 | P2 | Native help text described the manager as performing pick and pack. | Updated help to explain Picker app and packer handoff. |
| DS-05 | P2 | Web order acceptance visibility was tied to manager rather than partner role. | Aligned acceptance action with the current backend role matrix (partner/admin). |

## Remaining review items

| Severity | Item | Evidence / next step |
|---|---|---|
| P1 | Web refresh clears optional datasets to empty arrays after individual endpoint failures, which can look like a valid empty state. | `apps/dark-store-web/src/main.ts` catches optional requests and writes `[]` / `null`; add per-section freshness/error state and section retry. |
| P1 | Native picklist read has no request identity; a slow earlier order response may update the currently selected order. | `apps/dark-store-mobile/App.tsx` selected-order effect chains `getOrderPicklist().then(setPicklist)`; add request cancellation/identity and inline loading/error/retry. |
| P1 | Native product/catalog search effects have no request identity; stale results can win after a newer query. | Add sequence guards and test out-of-order completion. |
| P1 | Web event handler triggers a full quiet refresh for every socket event. | Batch/coalesce events or refresh only affected data; confirm socket event contracts first. |
| P2 | Web stock search and global refresh failure state should distinguish not-loaded, empty, stale and endpoint-error states consistently. | Add section-specific states and tests without making failed reads look healthy. |
| P2 | Picker operational strings are English-only; local-language rollout needs translation and native-speaker QA. | Do not ship machine-translated safety/quantity instructions without review. |
| P2 | Accessibility/device coverage remains unverified in this connector session. | Run Android low-end-device, TalkBack, camera denied, offline and narrow-screen scenarios. |

## Explicit unknowns and non-goals

- Private Swiggy/Instamart operator interfaces, internal APIs, databases, ranking/dispatch algorithms and SLAs are UNKNOWN. Do not present conjecture as observed fact.
- No shelf/bin coordinates or warehouse map should be displayed unless supplied by authoritative catalog/location data.
- Do not implement offline inventory or pick mutations without a server-backed idempotency and reconciliation design.
- Do not introduce batching or multi-order picking until the task lock and product-location model support it.
- This audit does not cover restaurant kitchen or dine-in flows.

## Verification status

The role contract and UI source were reviewed via GitHub. This execution environment did not provide a local checkout, package installation, Android emulator, or CI runner, so unit tests, typecheck, builds, and device flows have **not** been executed here. CI must be treated as pending until a runner actually executes the jobs; a runner-allocation failure is not a source-code test result.
