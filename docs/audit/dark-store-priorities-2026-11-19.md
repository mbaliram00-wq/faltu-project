# Dark Store REA and Engineering Priorities — 2026-11-19

**Status:** Partial — public evidence and current source reviewed; two reliability changes and regression assertions are on `feat/dark-store-read-recovery`. CI, local tests and device verification are pending.

## Executive decision

Faltu should copy the *operational principles* visible in public quick-commerce evidence, not attempt to reproduce Swiggy's private operator UI or assumed internal systems.

The immediate goal is accurate fulfilment with low operator effort: trusted stock, correct picking, a verifiable pack/handoff, dispatch visibility and fast recovery when reads fail. This is more valuable than AI dashboards, speculative route maps, or adding more tabs.

## Evidence and confidence

### Public Swiggy / industry evidence

- **Public fact — fulfilment application scope:** Swiggy's Google Play listing for [IM Retails Tasks](https://play.google.com/store/apps/details?id=com.swiggy.swiggyvendorapp) describes a Swiggy Fulfilment App for fulfilling orders, managing inventory and sales, and understanding customer purchases. The listing identifies it as an Instamart dark-store operations app and records an update on 14 September 2026. This confirms the broad operator problem space, not the app's complete screen design or private workflow.
- **Public fact — store network economics:** Swiggy's [November 2024 prospectus](https://www.swiggy.com/corporate/wp-content/uploads/2024/11/Swiggy-Limited-Prospectus_Final-filing-version.pdf) describes locating dark stores closer to consumer demand clusters and increasing store area/assortment to improve fulfilment efficiency, last-mile cost and basket economics. Its reported operating metrics are historical and should not be used as a current Faltu SLA.
- **Reported industry practice — quality control:** Mint's 5 September 2026 report, [Quick-commerce platforms race to hire quality checkers](https://www.livemint.com/industry/quickcommerce-quality-checkers-food-safety-blinkit-zepto-swiggy-instamart-dark-stores-business-fssai-licenses-warehouse-11788413317147.html), describes an Instamart quality-checker role inspecting packed orders before rider pickup, checking expiry and maintaining quality logs. This is reporting about a role/location, not proof that every Instamart store follows the same process.

### Faltu facts from current source

- `apps/dark-store-mobile` and `apps/dark-store-web` are manager/partner operations consoles. The separate `apps/picker-mobile` is the picker/packer floor tool.
- The backend role matrix keeps grocery picking and packing transitions with picker/packer roles; manager/partner views should monitor floor progress, not write pick quantities or mark work packed.
- Pick progress is server-owned through `Picklist` / `PicklistItem`; barcode/shelf values are optional catalogue fields and must not be invented.
- The current Prisma `StockSlot` model contains store, product, quantity, status, holder and reservation/version fields. The current schema has no `InventoryBatch` model. Some architecture/context documents mention InventoryBatch/FEFO, so those claims are not supported by the current schema.
- `PicklistItem.reason` can record a short-pick reason such as `EXPIRED`; this does not identify the expired lot, record an expiry date, or prove FEFO allocation.
- The picker app README lists batch picking/totes, weighted actuals, fresh/chilled/frozen/fragile classification, pack verification/label QR, handoff, issue photos and customer substitution policy as unavailable or without an endpoint.

### Inference and unknowns

- **Inference:** Reliable store operations need truthful exception states before they need sophisticated visualizations. A failed rider read must never be shown as zero riders; a failed queue read must never look like an empty queue.
- **Inference:** A durable pre-handoff pack/QC checkpoint is worth designing for food integrity and traceability. It must be server-authoritative and audited, not a local checkbox.
- **Unknown:** Swiggy's private UI layouts, service boundaries, database schema, picking/dispatch algorithms, thresholds and internal SLAs. None are asserted here or copied.

## Changes implemented on this branch

### DS-06 — dispatch and rider read recovery

**Files:** `apps/dark-store-mobile/App.tsx`, `apps/dark-store-mobile/src/role-recovery-regression.test.ts`

- A failed dispatch queue read now sets an explicit unavailable state rather than substituting an empty array.
- A failed rider-load read now sets its own unavailable state rather than displaying “No riders online”.
- Last-confirmed list data is retained, but dispatch actions are not offered while the queue is unavailable.
- Auto-assign is disabled when the queue read failed.
- Each affected section provides a Retry action through the existing store load path.

No inventory/order data model, HTTP contract, role matrix or server state machine was changed.

### DS-08 — store-switch data isolation and refresh fencing

**File:** `apps/dark-store-mobile/App.tsx`, with regression coverage in `apps/dark-store-mobile/src/role-recovery-regression.test.ts`

- Store switching clears prior outlet orders, inventory, dispatch/rider data, supply and statement data, selected-order detail and freshness markers before the new scoped session loads.
- Each full store refresh has a monotonically increasing request identity. Responses from a superseded store/session load are ignored.
- Session clearing invalidates in-flight refreshes and resets loading indicators so a late request cannot repopulate a signed-out screen.

This closes a cross-outlet stale-data/action window without changing server authorization or store-scoping rules.

### DS-07 — web live-refresh coalescing

**Files:** `apps/dark-store-web/src/main.ts`, `apps/dark-store-web/src/main.test.ts`

- Socket events are coalesced over a 160 ms window before triggering the existing full refresh.
- If a refresh is already active when the timer fires, one follow-up refresh is queued; additional events collapse into that same queued refresh.
- The same scheduler is used for the existing 120-second reconciliation poll.
- A pending timer/queued refresh is cleared on session expiry/sign-out.

This reduces duplicate read fan-out while retaining existing WebSocket and reconciliation behavior.

### Test assertions

Regression assertions now cover the dispatch/rider failure states, web refresh coalescing and store-switch request fencing. They have **not** been executed in this session; the existence of a test is not a passing result.

## Prioritized remaining engineering work

| Priority | Work | Why it matters | Required owner / gate |
|---|---|---|---|
| P1 | Reconcile inventory documentation with the actual schema; design real lot/expiry traceability and FEFO only if required for live operations. | Expired stock cannot be traced or allocated by batch using aggregate StockSlot alone. False FEFO claims are a food-safety and inventory-trust risk. | Commerce Fulfilment + Data Migration reviewer; explicit schema/migration approval, receiving flow and backfill/rollback plan. |
| P1 | Design a server-authoritative pack/QC checkpoint before rider handoff. | A picker short-pick reason is not a pack inspection. Record who checked what, pass/fail reason, time and outcome; block handoff when a mandatory check fails. | Commerce Fulfilment + Order Lifecycle + QA; do not add client-only checklist or parallel order states. |
| P1 | Verify read-recovery changes and role boundaries on CI and low-end Android. | UI source assertions do not prove runtime behavior, authorization, or network recovery. | QA independent review; run app tests/builds, TalkBack, process restart, offline/reconnect and delayed/out-of-order network cases. |
| P2 | Add measured store-level operating metrics from server events. | Needed to identify bottlenecks and improve contribution margin without guessing. | Analytics + Fulfilment: pick duration, short-pick rate, substitution rate, inventory variance and packed-to-rider-assigned time. Use server timestamps and clear denominators. |
| P2 | Add structured shelf/zone locations and pick-path optimization. | Current optional product location is not a full store map; routing on invented shelf coordinates will increase walking and errors. | Fulfilment + Backend/Data. Start with one store layout and scan-confirmed locations; measure walk time before wider rollout. |
| P2 | Consider batch picking/totes only after task locking and location data support it. | Without task ownership, tote identity, order separation and exception recovery, batching risks mis-sorts and customer-impacting substitutions. | Fulfilment + Order Lifecycle + QA; controlled store pilot and rollback. |
| P2 | Complete localization/accessibility/device QA. | Store-floor work happens under time pressure, variable lighting and weak connectivity. | Localization/accessibility review; native-speaker review of safety/quantity language; TalkBack, large text, camera denied, narrow web, offline and low-memory Android. |

## Explicitly deferred

- No AI substitution, AI expiry recognition, voice picking or generative copilot without reliable underlying product, customer and inventory signals.
- No fake shelf coordinates, heatmaps, cold-chain badges or route maps until authoritative data exists.
- No Redis-only inventory truth, offline stock mutation queue, or client-authoritative picked/packed state.
- No multi-order batching before task-lock, tote and traceability primitives exist.
- No new microservice, broker, database or paid warehouse platform for this stage.

## Verification and rollout status

- **Branch:** `feat/dark-store-read-recovery`
- **Base:** `master` at `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`
- **Changes:** manager/partner mobile dispatch read recovery; store-switch data isolation and stale-load fencing; web live-refresh coalescing; focused regression assertions; refreshed audit documentation.
- **API/schema/migration changes:** none.
- **Pull request:** [#281](https://github.com/mbaliram00-wq/faltu-project/pull/281), draft, not merged.
- **CI evidence:** PR-head runs observed during this review [CI #44433992657](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44433992657), [Security #44433992762](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44433992762) and [Mobile CI #44433992597](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44433992597) report failure. The inspected dark-store mobile typecheck/test, Android build, Security and CI gate jobs returned empty step arrays. Earlier job-log retrieval returned 404 because no logs were available. Rerunning the failed jobs produced the same no-step condition. The cause is **unknown**; these results neither prove a code failure nor prove a pass.
- **Local/device checks:** not run. This session had GitHub connector access but no local checkout, package installation, local test runner, emulator or physical device.
- **Release:** not merged or deployed. Keep the PR draft until CI produces executable job steps, focused tests/builds pass and QA reviews the failure paths.

Rollback is limited to reverting the files changed in this pull request. Because there is no API or schema change, no database rollback is required.
