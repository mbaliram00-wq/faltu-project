# Faltu Dark Store UI/UX refinement — 2026-11-17

**Status:** Implemented on a feature branch; test/build and device verification pending.
**Scope:** Grocery/dark-store partner and manager console (`dark-store-mobile`, `dark-store-web`). Picker/packer floor execution remains in `picker-mobile`. Restaurant kitchen/menu preparation is out of scope.

## Evidence boundary

- **FACT — Faltu source:** the console has role-aware orders, store intake, inventory, catalog, dispatch, supply, statements, notifications, scan/count and audit views. It uses the monolith API through `@faltu/api-client`; this is not a Firestore-backed store app.
- **FACT — authorization:** `packages/modules/order/src/access.ts` permits partner and manager store roles to accept eligible paid grocery orders. Neither role owns picker/packer floor transitions. The picker who claims an order owns picklist changes; packers seal eligible picker-claimed work.
- **FACT — official public competitor material:** the public Google Play listing for IM Retails Tasks describes an Instamart dark-store operations app. Its screenshots show task-state cards (unloading, item QC, put-away), a location-coded put-away task with a 1D/2D scan prompt, a placement confirmation and a simple store-layout schematic. This is public visual evidence only; it is not access to private Swiggy code, APIs, databases, internal processes or algorithms.
- **INFERENCE — Faltu design direction:** prioritise exception-first work, queue clarity, state-correct actions, authoritative stock truth and freshness over dashboard decoration. Do not copy visual identity or infer undocumented competitor internals.
- **UNKNOWN:** Swiggy's bin schema, route optimisation, concurrency, capacity rules, offline semantics and actual receiving workflow implementation. Faltu's current API also does not establish GRN/unloading/QC/put-away task support.

## Changes implemented

### Mobile role integrity
1. Added `canAcceptStoreOrder()` as the shared UI capability for partner, manager and admin.
2. Applied it to the mobile order card, detail CTA and accept action handler. Visibility and handler now use the same guard.
3. Added role regression cases for partner/manager/admin and picker/packer/rider/support/null.
4. Corrected the dark-store mobile README to the package's Expo SDK 58 runtime and documented the manager-vs-picker/packer boundary.

### Web command centre
5. Added a clearer store identity header, store status/intake command surface and horizontally scrollable navigation.
6. Tightened responsive layout, button/input targets, focus visibility and reduced-motion handling.
7. Limited the priority/attention list to five rows; the Orders view remains the place for deeper work.
8. Aligned web acceptance CTAs with the backend matrix for partner, manager and admin.
9. Added local search over the currently loaded store orders by order ID, buyer ID, product ID, hydrated item name, catalog product name, brand, barcode, category and pack/variant metadata. It does not claim to search server-side pages that have not been loaded.

### Reliability and stock truth
10. Added a testable realtime scheduler: event bursts debounce; events during an active refresh schedule one follow-up; an immediate manual refresh consumes a pending timer.
11. Hid Today KPIs/actions when the Today-orders read fails instead of rendering stale or zero-valued metrics. The API client caps `listOrders` at 200; when exactly 200 rows are returned, the dashboard now treats the result as potentially truncated, suppresses daily totals and disables bulk quick actions rather than pretending the set is complete. A server-side aggregate is the proper long-term fix.
12. Added a stock presentation helper that distinguishes an endpoint failure from a successful response with a missing inventory row. Failed stock reads render unavailable values and disable restock/count controls; a missing level becomes zero only after the inventory endpoint succeeds.
13. Barcode scan now reads the authoritative inventory level after resolving the product. It no longer substitutes `0 available` after a failed inventory read; scan restock/count actions require the exact product's level to be confirmed. A barcode lookup outage is not mislabeled as an unknown barcode.
14. Barcode lookups capture the selected store ID and verify the request generation after both network calls; a late response from an older scan/store cannot overwrite the current product's stock level.
15. Empty product-search pages do not call the inventory endpoint without `productIds`, avoiding an accidental unbounded inventory fetch.
16. Stock mutations require a successful inventory-level read for the currently selected store. Bulk count mode and scanned count posting are blocked when levels are stale, unavailable or the store context is missing.
17. Typing a new stock search immediately invalidates old rows, pagination and count drafts; old products cannot be counted/restocked while the debounced query is pending.
18. Barcode lookup errors distinguish a product miss from network/server failures; the latter remain visible as lookup outages instead of being falsely reported as a missing GTIN.
19. Store switching invalidates in-flight stock/scan reads, clears store-specific search/count/scan state and cancels the old stock debounce timer.
20. Dispatch, rider availability, handoff, reconciliation, inventory audit, notifications, supply and statements now show unavailable/last-confirmed messaging rather than implying a healthy empty result when a read fails.
21. Added the stacked PR base branch to the full CI workflow's PR branch allow-list so the `pnpm verify` gate can run for this temporary stack. PR #278 must be retargeted to `master` after PR #277 merges.

## Regression coverage authored

- `apps/dark-store-mobile/src/role-surface.test.ts` — order acceptance role matrix.
- `apps/dark-store-web/src/refresh-scheduler.test.ts` — debounce, in-flight coalescing and manual refresh.
- `apps/dark-store-web/src/stock-presentation.test.ts` — failed inventory read vs successful missing row and stock thresholds.
- `apps/dark-store-web/src/inventory-actions.test.ts` — mutation readiness for store-wide and scanned-product counts.
- `apps/dark-store-web/src/order-search.test.ts` — order/buyer/product/barcode/brand search and empty query.
- `apps/dark-store-web/src/main.test.ts` — role, refresh, stock freshness, barcode and error-state contracts.

Tests have been authored but have **not been verified as passing**. The latest full CI run for head `d58ec25` (`44098253423`) failed after approximately four seconds: `gate`, `integration`, `docker` and `Required CI result` all failed with empty step arrays. The associated Mobile CI run (`44098253432`) was later cancelled after its matrix jobs failed immediately; the dark-store typecheck job was cancelled too. All returned job step arrays were empty. The job-log endpoint returns `BlobNotFound`. This does not establish a code test failure or a passing build; GitHub Actions has not supplied executable verification evidence. Builds, browser rendering, emulator and physical-device results are not claimed.

## Required verification before merge

```bash
pnpm --filter @faltu/dark-store-mobile test
pnpm --filter @faltu/dark-store-mobile build
pnpm --filter @faltu/dark-store-web test
pnpm --filter @faltu/dark-store-web build
pnpm verify
```

Manual/device checks: partner and manager acceptance; picker/packer isolation; store switching during stock search/scan; inventory 403/500/offline/empty responses; camera denied; stock retry; realtime burst; dark/light; narrow viewport; keyboard focus; large text; TalkBack; low-memory Android.

## Swiggy patterns: adoption decisions

| Public pattern | Faltu decision | Guardrail |
|---|---|---|
| Task cards with state | Adopt for the existing picker/packer work queue | Task state remains server-owned and the picker lock remains authoritative |
| Location-coded picking | Use current `Product.location` only | Missing location stays unknown; no invented aisle/bin/map |
| Scan prompt and completion feedback | Adopt where existing scan APIs provide a product match | Wrong/unknown SKU causes no stock write; no client-only completion |
| Unloading, item QC, put-away | Defer | No current receiving/GRN/put-away task API or stock-receipt state |
| Store-layout schematic | Defer | No authoritative store bin graph, capacity, or route model |

## Non-goals retained

- No invented shelf/bin coordinates, layout maps or route optimisation.
- No unsupported multi-order/batch picking or offline mutation queue.
- No AI reorder/substitution recommendation without SKU-level evidence.
- No kitchen, chef, menu-prep or dine-in functionality.
- No claims of faster picking, improved conversion or shorter dispatch time until measured in a controlled pilot.

## Branch dependency and CI

This branch is based on `fix/auth-switch-store-session-scope-2026-11-17` (PR #277 head) so outlet-session changes remain intact. Keep PR #278 in draft until full CI produces executable job steps/logs, all required checks pass, and app/device checks pass. Merge/rebase sequencing must preserve the dependency; merge PR #277 first, then retarget #278 to `master`.

## Deep polish follow-on — 2026-11-17

The follow-on pass tightened the operational safety boundaries rather than adding speculative warehouse UI.

### Additional fixes

22. **Store-wide dashboard query:** the web Today query now sends only the local-day range and 200-row limit. It no longer inherits the Orders screen's active buyer or status filters, which previously could make store-wide daily totals appear complete while actually being filtered.
23. **Idempotent stock mutations:** added `@faltu/utils/idempotency` and applied it to all five web restock/count entry points and the mobile restock, count and adjustment writes. Each key is scoped to store + operation + canonical payload. Concurrent identical actions are ignored. When a request fails ambiguously, its key is retained in the active page/app runtime so an operator retry replays the same server operation; the key is discarded only after the API confirms success.
24. **Write result vs refresh result:** a successful write is not reported as failed merely because the follow-up stock read fails. The UI now says the mutation was saved and asks the operator to refresh stock. This avoids a second additive restock caused by confusing a read failure with a write failure.
25. **Count request contract:** web and mobile validate whole-number non-negative quantities and stop count requests above the server's 50-line limit. The operator is directed to post smaller batches; unsubmitted draft lines are not silently discarded.
26. **Native order window honesty:** mobile loads the latest 200 orders in descending creation order. If 200 are returned, the screen marks that snapshot as potentially truncated, labels the Orders view as latest-200-only, and hides daily KPIs rather than presenting an incomplete list as a store-wide daily total. A paginated order list and server-side daily aggregate remain the correct long-term design.
27. **Outlet switching:** mobile invalidates older load/search/scan generations only after the server confirms a store switch, then clears the old outlet's orders, stock, dispatch, supply, statements, scan, count and catalog context before loading the new outlet. Late responses from older load generations are discarded, including store-list, supply, statements and notification reads.
28. **Operational read truth:** mobile now distinguishes a successful empty rider/dispatch result from a failed read. Failed dispatch data disables Auto-assign and displays an unavailable/retry state; a failed store-details read displays an unknown status rather than implying the store is still loading or healthy.
29. **Barcode feedback:** native scanning now ignores stale responses after another scan or manual code edit, and separates “barcode not found” from temporary API/network failure.
30. **Authentication boundary:** the web mutation-key cache is cleared when the user signs out or the session is rejected; mobile clears it during session reset.
31. **Stale snapshot messaging:** Dashboard, Orders, Inventory and Dispatch now share a last-confirmed notice when the primary mobile refresh fails. It displays the last successful refresh age when available and states that mutations remain disabled until a successful refresh.

### Regression tests added

- `packages/utils/src/idempotency.test.ts` — same key survives an ambiguous failure, success consumes it, concurrent duplicate is blocked, and scopes stay separate.
- `apps/dark-store-web/src/today-orders-query.test.ts` — Today totals query excludes active Orders filters.
- `apps/dark-store-web/src/main.test.ts` — idempotent stock entry points, write-vs-refresh messaging, 50-line batch slicing, successful-line removal, remaining-draft retention and whole-number validation.
- `apps/dark-store-mobile/src/app-safety-contracts.test.ts` — capped order window, idempotent stock writes, 50-line batch/remainder behavior, quick +10/+50 restock actions, store-switch invalidation, dispatch/rider error states, stale snapshot warning and barcode errors.

Tests are authored only. They have **not** been executed locally or verified as passing in CI.

### Verification and residual risks

- At inspected code head `3e719e0`, GitHub Actions created CI run `44105204203` and Mobile CI run `44105204227`. Every returned job failed within seconds with `steps: null` and no job log URLs; fetching representative gate and dark-store typecheck logs returned Azure `BlobNotFound`. No test, typecheck, build or Gradle step was returned as executed. The failure cause is not established by the available run metadata. Combined commit status contained no individual status records.
- This check metadata does **not** establish that the source passes or fails. Keep the PR blocked until the exact latest head has executable job steps/logs and passing required checks.
- The package export was corrected and the updated `packages/utils/package.json` was successfully parsed as JSON. This is a source-content check, not a TypeScript build.
- The idempotency key cache is intentionally **in-memory**. A full browser reload or mobile process restart loses a key after an ambiguous network failure; a persistent per-session key adapter is a follow-up hardening item if operators need safe retry across process restarts. Do not claim cross-restart retry protection.
- Mobile order history still has no paging UI and no server-side daily aggregate. The screen is explicit about the 200-order cap rather than inventing completeness.
- No emulator or physical Moto G85 verification, TalkBack pass, browser screenshot, network fault injection or live-store workflow run has been performed in this session.

The release gate remains unchanged: keep PR #278 in draft; obtain executable CI logs and passing required checks for the exact latest head; run web/mobile/device checks; then review the final combined diff after PR #277 merges and retarget this PR to `master`.


## Latest deep-review correction — 2026-11-17

32. **Delayed count completion after outlet switch:** the native stock-count flow now rechecks the captured store/load generation after the server confirms the count write and before it clears or edits the current count draft. If the operator switched outlets while the old request was in flight, the write remains correctly attributed to the old store, but the response cannot clear or rewrite the new store's draft. The UI reports that the previous-store count was saved and asks the operator to refresh the current store. A regression contract covers this guard in `app-safety-contracts.test.ts`.

### Exact latest verification snapshot

- Latest branch head after this correction: `9dd0fecaf7f849e7fb85884b4b903cadcb21bd48`.
- GitHub returned no PR workflow-run records yet for this exact head when inspected.
- The immediately preceding head `1c29ce46af184cc8e8a33d4b80818463e0180689` had CI run `44104678788` and Mobile CI run `44104678727`; all returned jobs failed immediately with `steps: null` and no log URLs. The combined commit-status endpoint returned no individual status entries.
- This metadata still does not establish whether source tests or builds pass or fail. No local commands, browser preview, emulator, physical-device or TalkBack verification were executed in this session.


## Final operator-workflow polish — 2026-11-17

33. **Quick restock parity in mobile:** wired the documented +10 and +50 controls into the Add mode of the existing stock-adjustment sheet. Both actions require an explicit confirmation, use the same idempotent restock handler, show operation loading state and are disabled while another action is running or the app is degraded. The help copy now matches actual controls.
34. **Stock-count batching:** web and mobile sort count drafts by product ID, submit the next batch of at most 50 lines, remove only API-confirmed lines from the draft, and retain the remainder for the next post. The confirmation and success copy state how many lines remain. Failed writes preserve the complete attempted batch and its idempotency key for retry; no later draft lines are silently dropped.



33. **Dashboard queue isolation:** the web dashboard now fetches the oldest 50 `PAYMENT_CONFIRMED` orders independently of the Orders screen's buyer/status filters. It labels a 50-row result as potentially capped and displays an explicit unavailable state if the queue read fails. Queue-read failure is scoped to the dashboard queue; it does not unnecessarily disable unrelated inventory or dispatch mutations. A regression contract covers the independent query and scoped error state.


### Verification update after dashboard queue correction

- Exact inspected head: `940b9691f84e61f75262cb3fd138071aba2a844a`.
- CI run `44105562267` and Mobile CI run `44105562255` both failed immediately. The returned job records have `steps: null` and no job log URLs; fetching the gate log returned Azure `BlobNotFound`. The CI workflow's `gate`, `integration`, `docker` and required-result jobs failed; all mobile matrix jobs also failed without executable step evidence.
- This repeated pattern still does not identify the cause or establish a source-code failure. It also does not establish a passing build. The latest commit must be rechecked after GitHub Actions provides usable logs.
- PR #277 status at this inspection: `open`, merged: `false`. PR #278 remains stacked on its branch until that dependency is resolved.


## Mobile Orders usability pass — 2026-11-17

35. **Product-aware order search:** mobile Orders search now matches order ID, buyer/user ID, product ID, item name, catalog product name, brand, barcode, category, variant and pack-size metadata from the currently loaded store-scoped snapshot. Search remains local and does not imply server-wide pagination. Matching is case-insensitive and whitespace-only input leaves the list unfiltered.
36. **Accurate result count:** the Orders header now reports the post-filter result count, so search, lifecycle bucket and status filters no longer leave a misleading pre-search count on screen.
37. **Consistent filter interaction:** selecting a secondary status chip clears the primary lifecycle bucket. This prevents mutually incompatible selections (for example, an Active bucket plus a Delivered chip) from creating a confusing empty result.
38. **Search metadata freshness:** the memoized order filter now depends on the product catalogue snapshot, so a refresh that updates product names/barcodes also updates search matches. The helper uses locale-independent Unicode lowercasing to avoid runtime-specific locale-data requirements on low-end Android/Hermes builds.

### Regression coverage

- `apps/dark-store-mobile/src/order-search.test.ts` covers order/buyer/product/brand/barcode matching, case-insensitive matching, blank queries and misses.
- `apps/dark-store-mobile/src/app-safety-contracts.test.ts` covers product-aware search fields, product metadata dependency, accurate filtered counts and mutually consistent status filters.

Tests are authored but remain unexecuted in this session. No TypeScript, unit-test, emulator or physical-device result is claimed for these changes.


39. **Web order-window honesty:** the web console now detects when a filtered order read returns the backend maximum of 200 rows and displays a warning that older matching orders may be omitted. The warning tells operators to narrow status or buyer filters before interpreting a missing result. It does not imply pagination or complete history.
- Added a source regression contract in `apps/dark-store-web/src/main.test.ts`.


## Latest continuation-pass verification — 2026-11-17

- Exact inspected feature head before this documentation update: `5187048086082cf10e1e4879fec1124a70426f44`.
- CI run `44107450635` and Mobile CI run `44107450540` both concluded `failure`. Every returned job had `steps: null` and no job log URL. This supplies no evidence that tests, typecheck, web build, Android build or integration steps actually executed.
- The failure metadata does not establish a source-code regression; it also does not establish a pass. No local test/build commands, web rendering, emulator, physical-device or TalkBack verification were performed in this session.
- PR #277 remains `open` and merged: `false`. PR #278 remains stacked on its outlet-session branch and must not be retargeted to `master` until #277 is merged.


## Picker/packer safety and progress refinement — 2026-11-17

40. **Distinguish pending from short:** the server creates every picklist row at `pickedQty = 0`. A zero or partial quantity with no `reason` is therefore still pending, not a picker-confirmed short. Only a short quantity with an explicit server reason (`DAMAGED`, `EXPIRED`, or `NOT_STOCKED`) counts as a completed short decision. Full quantity is complete.
41. **Pack requires decisions, not merely rows:** detail footer and queue-card primary actions now require every line to be either fully picked or explicitly short-reasoned. Picklist row existence alone is not completion. This prevents the initial zero-filled picklist from showing false 100% progress or enabling packing.
42. **Keep unfinished work at the top:** the detail view now advances past a line only when it is fully picked or has an explicit short-pick reason. A deliberate zero-quantity short can still offer substitution.
43. **Regression coverage:** pure logic tests cover zero/partial untouched rows, reasoned zero-quantity shorts, server-created picklist rows and short-pick blocker calculations; screen contracts cover the completed-work pack guard.

These are source-level changes only. Unit tests, typecheck, Android build, emulator, physical device and accessibility verification have not been executed in this session.


44. **Overlapping shortage accounting:** when the catalogue already predicts a shortfall for a line, a reasoned picker shortage now adds only the extra shelf deficit beyond that catalogue shortfall. The same line and missing units are not counted twice in blocker totals or the pack-override summary.


45. **Picker/packer capability split:** picker-only quantity steppers, scan confirmation, short reasons and substitutions are now hidden from packer sessions. The packer can review the order and use the pack transition only after the picker has claimed it and every line has a completed decision.
46. **Server enforcement:** the picklist PATCH route now calls the existing `canUpdatePicklist` policy, which requires role `picker`, order status `PICKING`, and `pickerId === user.sub`. Packer, partner, manager, admin and kitchen cannot write line quantities even if they call the endpoint directly. A route-level regression test exercises packer denial and assigned-picker success.


## Picker/packer continuation verification — 2026-11-17

- Latest source changes inspected at route-test commit `99c9c9de07409c59d1605fdc8a01f6dc69a4995f`; latest PR head before this note: `1a521cd8ca2a6012c7dd088c95f5651b3fe6cb23`.
- CI run `44113070255` and Mobile CI run `44113070232` both concluded `failure`. Returned job records again had `steps: null` and no job log URLs. There is no executable evidence that tests, typecheck, integration or Android builds ran.
- Do not interpret these results as a code test failure or a passing check. Local test/build, emulator, physical device and TalkBack checks remain unverified.
- PR #277 remains `open` and merged: `false`; PR #278 remains stacked on it.

## Picker/packer stale-request isolation (2026-11-17)

- Substitution candidate reads now carry a monotonically increasing request id and the current auth-session generation. Only the latest request in the active session may publish candidates or errors.
- Starting a newer candidate lookup supersedes the older one; closing the candidate sheet or leaving the order screen invalidates its outstanding read; logout/session replacement clears candidate state and prevents a prior session's response from repopulating it.
- Order history is now stored with its order id. The screen renders history only for the currently open order and ignores older responses when a newer load starts.
- Order-history reads are invalidated when the order screen changes or unmounts, preventing late results from leaking into the next order's history.
- Added pure latest-request helper tests and floor-workflow contract coverage for candidate/session and order-screen ownership.
- These tests are authored but not run in this GitHub-only session. CI, typecheck, Expo build, emulator/device, and TalkBack verification remain outstanding.

## Visual-system and inventory refinement — 2026-11-18

### Implementation changes

32. **Shared semantic palette:** removed the dark-store web-only yellow/paper overrides. The web shell now consumes the shared Faltu light/dark semantic tokens for page surfaces, accent actions, borders and text. The ops mark and active tab foreground use the token's contrast-aware on-accent colour.
33. **Native token parity:** removed the mobile `FLOOR_LIGHT` override and the `floor` ThemeProvider prop. Dark Store mobile now uses the same `useFaltuTheme({ dark })` semantic light/dark system as the other Faltu apps.
34. **Primary action contrast:** native primary buttons use `colors.accent` and `colors.textOnAccentPrimary`. This token deliberately changes its foreground with the light/dark palette; it avoids white-on-mint contrast failures.
35. **Status and navigation semantics:** store availability indicators use semantic success/warning/error tokens. Selected mobile navigation and filter chips use semantic accent surfaces and contrast-aware foregrounds in both themes.
36. **Elevation consistency:** web cards use shared `--shadow-sm` and `--radius-lg`; native cards/KPIs use the theme's `colors.shadow` token rather than a fixed black shadow.
37. **Inventory scan affordance:** the native inventory search row has a labelled Scan action with an accessibility label/hint and the existing permission-denied typed-barcode fallback remains available.
38. **Product identity truth:** native inventory rows show shelf/location and barcode only when the catalogue response supplies those values. The UI does not invent a shelf/bin location.
39. **Count-mode separation:** while physical count mode is active, tapping a stock row no longer opens the stock-adjustment sheet. The row is disabled as an adjustment action and its accessibility copy directs the operator to the count field.
40. **Regression coverage:** added web and mobile visual-theme contract tests for token usage, light/dark contrast tokens, inventory scan affordance, optional location/barcode metadata and count-mode tap behaviour.
41. **Generated test inventory:** regenerated `docs/TEST_CATALOG.md` on 2026-11-18 to include all 12 unit-test files that were absent from the branch's checked-in catalogue, including the two new visual-theme contract tests. Test counts are derived from the test declarations in source; this update is not evidence that those tests executed.

### Source-level review

- Web CSS no longer contains the dark-store yellow/paper colour overrides (`#F8CB46`, `#E6B423`, `#F6F3EA`, `#FDFCF8`).
- Native dark-store UI no longer contains the `FLOOR_LIGHT` palette, the prior fixed primary yellow, or the old hardcoded floor green.
- Light primary foreground/background contrast from the shared tokens is approximately 5.47:1; dark primary contrast is approximately 7.77:1. The active light tab combination is approximately 4.86:1. These are token-based calculations, not screenshot measurements.
- The tests were read back from the branch and the generated catalogue includes all 12 previously missing paths. No local TypeScript, Vitest, Vite, Expo, Gradle or browser command was executed in this GitHub-only session.

### Verification blocker and release state

- GitHub Actions run attempt 2 for head `ebbc72cb8b716f79ebdfb8fb3484f6698a9bf791` still returned runner ID `0`, no runner name, empty step arrays and `BlobNotFound` job logs for both CI and Mobile CI. Re-running the jobs did not change that result.
- Repository issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) records the same pre-runner failure pattern. The exact cause is still unknown; the metadata does not establish a source-code failure or a passing test/build.
- No web screenshot, browser interaction, emulator, physical Android, camera-permission, TalkBack, offline-network or Moto G85 verification is claimed.
- PR #278 remains a draft stacked on PR #277. Keep it draft and do not merge or retarget it until PR #277 is resolved, exact-head CI has actual steps and green results, and web/mobile/device checks pass.

### Exact-head CI recheck — 2026-11-18

After the source, regression-test and generated-catalogue commits, the latest PR head is `04998fe0efe7262020baab3ddc4244df65f5a74e`.

- CI run [44218435572](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44218435572) and Mobile CI run [44218435521](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44218435521) both failed within seconds.
- The raw GitHub Jobs API for both exact-head runs reports `runner_id: 0`, an empty runner name and zero steps for every applicable job. Representative timestamps are 2026-11-18 01:47:09–01:47:13 UTC.
- No TypeScript, Vitest, Vite, Expo, Gradle, integration or Docker command is reported as executed. Commit status has no individual status records.
- This remains a runner-allocation/observability blocker consistent with issue #54. It neither proves source failure nor supplies passing verification. Do not promote or merge the PR.

### Final exact-head check — 2026-11-18

The catalogue path-order correction advanced the branch to `86dacf201496ec13df19e85f746f528d4cb52347`.

- CI run [44218712215](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44218712215): five jobs returned; gate, integration, Docker and required-result failed, Expo matrix skipped. Applicable jobs had zero steps; raw Jobs API runner IDs were `0` (or null for the skipped matrix).
- Mobile CI run [44218712593](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44218712593): all 18 jobs failed with zero steps and runner ID `0`.
- Jobs completed roughly 1–2 seconds after start. The run metadata contains no test/build execution evidence and no individual commit statuses.
- The current test catalogue has 354 unit-test rows, no duplicate paths, generator-compatible default lexical ordering, date `2026-11-18`, and all 12 paths added in the previous sync pass. The generator's `--check` command itself remains unexecuted because no checkout/runner execution was available.
- PR #278 remains draft and based on PR #277. No merge, rebase, release or device verification was performed.

### Post-report exact-head recheck — 2026-11-18

The report update advanced the final branch head to `7ad18560f40bdc897f03dc84085fbfafe48eb226`. Its own workflow runs repeated the same blocker:

- CI run [44218853037](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44218853037): five jobs; gate, integration, Docker and required-result failed; Expo matrix skipped.
- Mobile CI run [44218853053](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44218853053): 18 jobs failed.
- The raw Jobs API reports zero steps throughout, runner ID `0` and no runner name for every applicable job. Representative jobs ended 1–2 seconds after start.
- No exact-head test/build command is evidenced as executed. No merge or release action was taken.

## Inventory exception truth refinement — 2026-11-18

A deeper source review found a false-exception path in the native order queue: `inventory.find(... )?.available ?? 0` classified a missing row or a failed core inventory read as zero stock. That could promote an unverified picking order into the Exceptions bucket and the Home attention count.

### Corrective change

- Added `hasConfirmedInventoryShortage` as a pure helper.
- A shortage is now considered only when the core store inventory snapshot is available (the mobile load is not degraded).
- A missing SKU row is treated as zero only after the inventory endpoint completed successfully, preserving the existing zero-row contract.
- Non-finite stock values do not create shortage exceptions.
- Substituted lines do not trigger an original-SKU shortage.
- The same helper now drives the Home priority order, Orders > Exceptions predicate and Home exception count.
- Order detail stock copy now distinguishes unavailable stock from a last-confirmed value during a degraded refresh; it no longer displays an unverified zero.
- Added five regression cases for unavailable reads, successful missing rows, explicit zero/positive levels, substitutions and invalid numeric values.
- Registered the new test in `docs/TEST_CATALOG.md` (355 unit-test rows).

### Verification boundary

The source and test files were read back from GitHub. Tests have not been executed; exact-head CI, typecheck, Android build, browser and device verification remain pending. This change narrows a false-positive operational signal; it does not change inventory APIs or stock mutation permissions.

## Independent read-state and picker stock-search refinement — 2026-11-18

### Dark-store mobile read isolation

- Added `settleRead` so the core Orders and Inventory requests resolve to independent `available/unavailable` results instead of one rejection aborting their shared `Promise.all`.
- Introduced separate Orders and Inventory read states and independent last-confirmed timestamps/errors. A stock endpoint failure no longer marks the order queue unavailable; an order endpoint failure no longer discards a successful inventory result.
- Store details, Dispatch queue and rider availability retain their own availability states. The `/me` session boundary remains global: an authentication/session failure still clears the session and blocks all mutations.
- The mutation dispatcher now accepts explicit read scopes: Orders, Inventory, Store, Dispatch or None. Dispatch actions require both a confirmed order snapshot and dispatch queue; inventory writes/counts require a confirmed inventory snapshot; intake/open operations require confirmed store details; notification acknowledgements do not depend on unrelated reads.
- The Inventory screen distinguishes syncing, unavailable, last-confirmed and current stock. It never labels unconfirmed quantities as out of stock, disables stock filters/mutations/count posting until inventory is current, and reports the latest refresh error alongside last-confirmed stock.
- The Orders screen distinguishes an empty successful queue, a loading queue and an unavailable queue. Last-confirmed orders remain visible as stale context, but order actions are blocked until a successful order read.
- Home stock alerts and order-substitution exceptions are based only on confirmed inventory. Stock badges are suppressed while inventory is unknown.
- Store-intake handlers now check the store-read state in the UI handler as well as the mutation dispatcher.

### Picker stock-search refinement

- Extracted stock search into `matchesStockProductSearch`.
- Search now matches product name, category, SKU, brand, barcode, pack size, variant label and shelf/location, case-insensitively.
- Search uses only catalogue fields that are actually returned; no location or barcode is fabricated.
- Added four focused tests covering brand/barcode, pack/shelf, existing name/category/SKU behaviour, and empty/missing metadata.

### Regression coverage and catalogue

- Added `apps/dark-store-mobile/src/read-state.test.ts` — 3 tests for success, isolated failure and mixed independent reads.
- Expanded `apps/dark-store-mobile/src/app-safety-contracts.test.ts` to 10 checks, including read isolation and resource-specific mutation gates.
- Added `apps/picker-mobile/src/lib/stock-search.test.ts` — 4 search tests.
- `docs/TEST_CATALOG.md` now contains 357 unit-test rows. The catalogue was checked for duplicate paths, inclusion of both new suites and the generator's default lexical path ordering. The generator's executable `--check` command was not run.

### Verification boundary

- Latest exact-head runs for source head `c656cf42ce95a709c8e15439bfd2406ebc76c7be`: CI [44226765454](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44226765454) and Mobile CI [44226765653](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44226765653).
- The raw Jobs API reports runner ID `0`, no runner name and zero steps for all applicable jobs; jobs ended approximately 1–2 seconds after start. There are no individual commit-status records. The runs provide no evidence that TypeScript, Vitest, Vite, Expo, Gradle, integration or Docker commands executed.
- This repeats the runner-allocation failure tracked in [issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54). It is not evidence of a source-code failure or a pass.
- Tests are authored and read back from GitHub, not executed. No browser screenshot, Android build, emulator or physical-device/TalkBack check is claimed.
- PR #278 remains draft and stacked on PR #277. Do not merge or retarget until PR #277 is resolved, current-head checks have executable passing steps, and browser/Android verification is completed.


## Malformed inventory quantity and reserved-stock safety — 2026-11-18

A follow-up review of the native stock surface found that null/string/non-finite quantities could still be coerced to zero in the stock list and adjustment flow. The adjustment path also defaulted malformed reserved stock to zero even though the server count endpoint subtracts reservations from the submitted physical on-hand quantity.

### Implemented

- Added `confirmedAvailableForProduct`: unavailable snapshots and malformed quantities return unknown; only a successfully loaded complete snapshot may interpret a missing SKU row as zero.
- Added `confirmedReservedForProduct`: a missing row in a confirmed snapshot means zero reservations, but an existing row with malformed reservation data remains unknown.
- Stock filters now include only products with confirmed numeric values; unknown rows are not falsely classified as low/out of stock and sort after confirmed quantities.
- Inventory rows show “Stock data unavailable” for malformed values and disable quantity-derived adjustment actions for that row.
- Out-of-stock/low-stock empty states now say “No confirmed…” and explicitly exclude products with unknown quantities.
- Order detail stock copy no longer prints malformed values or coerces them to zero.
- Absolute stock adjustments require both a valid available quantity and a valid reserved quantity. If either is unknown, the operator must refresh rather than submit a potentially incorrect count.
- Added focused tests for null, string, NaN, Infinity and malformed reserved quantities; expanded the app safety contract to prohibit the previous `?.available ?? 0` fallback.

### Verification boundary

Changes and tests were read back from the feature branch. No local Vitest, TypeScript, Expo, Android, emulator or device command was executed. GitHub Actions has repeatedly failed before returning any runner steps on this PR; exact-head checks must be inspected again after this commit. Keep PR #278 draft and stacked on PR #277 until executable CI and device/accessibility verification pass.


## Native order-history pagination — 2026-11-18

Repository inspection confirmed that the existing order API already supports `limit` (1–200) and `offset` (0–10,000), with store scoping resolved from the authenticated session. The native app had not used that capability and stopped at its first 200 rows.

### Implemented

- Added an explicit **Load older orders** action to the Orders list; it requests the next 200-row page only when the operator asks.
- Appends older results while de-duplicating order IDs, so an overlapping page does not render duplicate cards.
- Ignores a page response if a refresh, sign-out or store switch has advanced the load generation.
- Resets pagination state on sign-out, outlet switch and fresh load.
- Keeps local search/filter counts explicitly scoped to the pages already loaded.
- Keeps Home attention counts and daily KPIs marked incomplete while another page remains; daily totals become visible only after a short final page confirms the loaded window is exhausted.
- Stops at the existing API offset ceiling (10,000; at most 10,200 rows with 200-row pages) and explicitly states that this screen does not yet expose server-side date/status filters for older history.
- Fixed a malformed JSX opening tag in the Orders search row found during the same source pass.

### Limitations

- This is offset pagination, not a snapshot cursor. Concurrent order inserts can cause overlap; client-side ID de-duplication prevents duplicate cards, but stable cursor pagination remains the stronger long-term solution.
- The API offset ceiling means very old records beyond the accessible window still require narrower server filters or a cursor-based endpoint.
- No new backend contract was invented; the implementation uses the already-supported route/client parameters.

### Verification boundary

Pagination and regression-contract source were read back from GitHub. Tests/typecheck/Expo build were not executed because the available GitHub Actions runs have no runner steps/logs. No Android device, TalkBack, network interruption or production-store verification is claimed.


## Server-backed daily operations summary and stable order cursors — 2026-11-18

### Daily Home KPIs

- Added an uncapped operational aggregate to the existing store report response. The aggregate groups all orders created in the outlet's local calendar day by status in Postgres; it does not depend on the 200-order list cap or the historical chart sample.
- Partner "All Outlets" summaries group outlets by their configured IANA timezone and compute each local-day boundary independently. Missing or invalid outlet timezone metadata falls back to `Asia/Kolkata`.
- Home now consumes the report's `todayOps` payload for total orders, open, unaccepted, preparing, ready-to-dispatch, in-delivery, delivered, cancelled, revenue and AOV.
- Report reads are independent of Orders and Inventory reads. A failed/missing report displays an explicit unavailable state instead of a false zero.
- Refunds are reconciled against the payment ledger for `SETTLED` orders created today. The refunded settlement amount/count is removed once from revenue/AOV after status groups from all outlet timezones have been consolidated.
- Added tests for all-status grouping, the uncapped override, refunded `SETTLED` records, India/UTC day boundaries and US daylight-saving boundaries.
- The historical sales chart remains a separate bounded 20,000-row sample; this change only makes operational daily KPIs complete. A fully SQL-aggregated historical chart is still a separate optimization.

### Stable keyset order pagination

- Added `GET /orders?pagination=cursor&limit=200` for authenticated store queue roles. The first request omits `cursor`; subsequent requests send the previous page's `nextCursor`.
- The database uses a deterministic `createdAt DESC, id DESC` tuple and fetches one extra row to calculate `hasMore`.
- The service resolves the cursor anchor and verifies that its `storeId` belongs to the already-authorized store scope. A partner may narrow the page to owned `storeIds`; a manager/picker/packer/kitchen caller cannot override the session store.
- Cursor mode rejects buyer/global-list roles, malformed/cross-store cursor anchors, offset, sort and unrelated filters instead of silently ignoring them.
- The response shape is `{ items, nextCursor, hasMore }`. The legacy `GET /orders` Order[] and offset path remain unchanged for existing callers.
- Added the composite `Order(storeId, createdAt, id)` index and a migration to support the cursor scan.
- Mobile Dark Store now uses the cursor page client for initial and subsequent queue reads. It keeps ID de-duplication and ignores late page results after refresh, sign-out or store switch. Search and filters still apply only to locally loaded pages.
- Added API-client, repository and route regression tests for request shape, stable tuple ordering, paging limit, store-scope authorization, cross-store cursor rejection and invalid mixed pagination modes.

### Verification boundary

- Source, migration, documentation, mock client and test files were read back from the feature branch.
- Tests are authored, not executed. The latest Actions runs continue to fail before runner allocation with empty job step arrays and no job logs; this is not evidence of a source test failure or a pass.
- No local Prisma migration check, Vitest, TypeScript, Expo/Gradle build, browser render, Android emulator, physical Moto G85, TalkBack or network-fault verification is claimed.
- Keep PR #278 draft and stacked on PR #277 until Actions exposes executable steps and the complete web/mobile/device release gate passes.


## Dashboard stock summary integrity and latest branch reconciliation — 2026-11-19

A current-head review confirmed that stable cursor pagination and the store-authorized daily operations aggregate are already present on this branch:

- The native queue starts with `listStoreOrderPage({ limit: 200 })` and continues using the server-issued cursor.
- The backend keyset query orders by `createdAt DESC, id DESC`, uses the matching `[storeId, createdAt, id]` index, fetches one extra row for `hasMore`, and verifies that the cursor anchor belongs to the caller's authorized store scope.
- Dashboard daily KPIs use `GET /stores/:storeId/report` and its server-side `todayOps` aggregate, rather than summing the currently loaded order cards. The monolith groups by order status within each store's local-day boundary; refunded settled payments are excluded from revenue/AOV.

The remaining stock summary defect found in the same pass was fixed:

- Replaced the dashboard's `row.available ?? 0` classification with `summarizeInventoryStock`, which only counts finite numeric stock quantities.
- Malformed/null/string/non-finite quantities are counted as unknown and excluded from out-of-stock/low-stock counts.
- Added a visible dashboard attention item and inventory tab badge for unknown stock values so the operator can investigate instead of seeing false shortages.
- Updated the mobile safety contract that still asserted the removed offset-pagination path; it now asserts the cursor queue and server report contract.
- Added dashboard stock-summary regression coverage. Current catalogue counts: `inventory-exception.test.ts` 11 tests; `app-safety-contracts.test.ts` 13 tests. These counts are authored source counts, not passing execution results.

### CI retry status

- Latest inspected head before this documentation update: `eb98fac5bf9a63e0b39213d843a1f197cab3b556`.
- CI run `44430747826` and Mobile CI run `44430747828` both returned failed jobs with `steps: null` and no job log URLs.
- A failed-jobs-only retry was requested for both runs. The retry request was accepted; the retry must still be checked for actual runner assignment, steps and logs.
- This session cannot inspect or change repository Actions settings, account billing/spending limits, or hosted-runner entitlements. No runner root cause is claimed.
