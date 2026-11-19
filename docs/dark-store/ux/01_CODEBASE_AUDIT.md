# 01 — Codebase audit (refreshed)

**Status:** Current-code review, partial — 2026-11-19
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

## Findings addressed in current branch

| ID | Severity | Finding | Change |
|---|---|---|---|
| DS-01 | P1 | Native ops console exposed Start picking / Mark packed actions even though partner/manager do not own dark-store floor transitions. | Replaced with read-only floor-stage guidance. |
| DS-02 | P1 | Native ops console exposed +/- pick-quantity controls that called the picker-only API directly, bypassing the shared action guard and error handling. | Removed direct picklist writes; display read-only per-line progress. |
| DS-03 | P1 | Web ops console exposed Start picking / Mark packed controls for manager/partner. | Removed controls; show read-only stage labels. |
| DS-04 | P2 | Native help text described the manager as performing pick and pack. | Updated help to explain Picker app and packer handoff. |
| DS-05 | P2 | Web order acceptance visibility was tied to manager rather than partner role. | Aligned acceptance action with the current backend role matrix (partner/admin). |

## Remaining review items — refreshed 2026-11-19

The 2026-11-10 table below is superseded by this current-source check:

| Severity | Item | Evidence / next step |
|---|---|---|
| P1 | Mobile dispatch/rider reads previously became empty arrays on endpoint failure, which could be misread as “no riders” or “empty queue”. | Addressed on branch `feat/dark-store-read-recovery`: preserve last-confirmed values, show per-section unavailable/error + retry, and disable auto-assign when the queue read failed. Regression assertions added; not run yet. |
| P1 | Web socket bursts caused repeated full refreshes and could overlap a large request fan-out. | Addressed on branch `feat/dark-store-read-recovery`: 160 ms coalescing window and at most one queued follow-up after an active refresh. Regression assertions added; not run yet. |
| P1 | Store switching could leave the previous outlet's rows visible while the new scoped token loaded; older async loads could also win the race. | Addressed on branch `feat/dark-store-read-recovery`: clear store-scoped operational data, invalidate previous load generations and ignore stale responses. Regression assertions added; not run yet. |
| P1 | Documentation claims InventoryBatch/FEFO, but the current Prisma schema has no `InventoryBatch` model; `StockSlot` stores aggregate store/product quantities and statuses. | Treat expiry/lot traceability and FEFO as not implemented until a canonical schema, receiving flow, reservation allocation and picker reads are designed and verified. This needs Commerce Fulfilment + Data Migration review and explicit schema approval. |
| P1 | Picker pack verification/label QR has no endpoint in the current picker app contract. | Design a server-authoritative pack/QC checkpoint and append-only audit record before showing a new UI control. Do not use local-only checkboxes to claim an order passed QC. |
| P2 | No store layout/aisle topology or batch-picking/tote contract is established by the current picker app. | Keep single-order picking. Add route optimization or multi-order batching only after authoritative locations, task locks, tote identity and contention behavior exist. |
| P2 | Local-language, accessibility and low-end device coverage is not verified by this GitHub-only review. | Run native-speaker QA for English/Hindi/Bhojpuri where enabled, TalkBack, large text, camera denied, offline/reconnect, narrow web and low-memory Android. |
| P2 | Operational performance needs a trustworthy baseline before introducing charts or incentives. | Measure server-derived pick duration, short-pick rate, substitution rate, inventory variance and packed-to-rider-assigned time; do not derive them from client clocks or UI state. |

The native picklist request identity, retry/error state and product/catalog search request fencing are already present in current `apps/dark-store-mobile/App.tsx`; they are not open findings. The web refresh currently retains prior section values and records endpoint failures in `refreshIssues`; the earlier statement that it wrote all failed optional reads as empty arrays was inaccurate for current source.

Implementation and evidence details are in [dark-store-priorities-2026-11-19.md](../../audit/dark-store-priorities-2026-11-19.md).

## Explicit unknowns and non-goals

- Private Swiggy/Instamart operator interfaces, internal APIs, databases, ranking/dispatch algorithms and SLAs are UNKNOWN. Do not present conjecture as observed fact.
- No shelf/bin coordinates or warehouse map should be displayed unless supplied by authoritative catalog/location data.
- Do not implement offline inventory or pick mutations without a server-backed idempotency and reconciliation design.
- Do not introduce batching or multi-order picking until the task lock and product-location model support it.
- This audit does not cover restaurant kitchen or dine-in flows.

## Verification status

The role contract, app code, schema and tests were reviewed via GitHub. This execution environment did not provide a local checkout, package installation, Android emulator, or test runner, so unit tests, typecheck, builds, and device flows have **not** been executed here. The reliability changes described above exist only on branch `feat/dark-store-read-recovery` until reviewed and merged. CI must be treated as pending until a runner actually executes the jobs; a runner-allocation failure is not a source-code test result.
