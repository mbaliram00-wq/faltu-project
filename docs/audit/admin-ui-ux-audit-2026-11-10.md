# Faltu Admin UI/UX Audit — 2026-11-10

## Scope and evidence

Reviewed `apps/admin-web`, `apps/admin-mobile`, the shared `docs/UI_UX_SYSTEM.md`, `packages/utils/src/login-otp.ts`, and the API client contract. This audit covers the global administrator control plane for grocery/quick-commerce and restaurant delivery operations. It does not treat partner, picker/packer, rider, or support work as admin responsibilities.

## Findings addressed in this branch

| Priority | Finding | Change |
|---|---|---|
| P1 | Browser session expiry could leave the operator with a stale privileged shell. | Added a fetch-boundary 401 observer for the cookie-authenticated browser session. It clears the full operator-visible snapshot and returns to sign-in without changing HttpOnly-cookie/CSRF authentication. Added regression tests for authenticated 401, anonymous 401 and success. |
| P1 | Sign-out left order, payment, dispatch and inventory data in the mobile admin process. | Disconnect now clears all privileged data, errors, loading/confirmation state and queued WebSocket refresh work. |
| P1 | A dashboard incident could point to an order outside the first 100 rows; Orders silently fell back to the queue. | Resolve incident-linked order IDs directly, show loading, and provide a retryable not-found state. |
| P1 | A fetched incident-linked order could render without event history; the history Retry handler also dereferenced the queue-only selected object, and overlapping history requests could display the previous order's events. | Load the authoritative timeline whenever the active detail order changes, fence late responses by request identity, reload the currently visible order after a mutation, and retry using the detail order id. Back dismisses the deep link and returns to the queue. |
| P1 | Dispatch, auto-assignment and restock actions could execute without a second operator confirmation. | Added explicit impact confirmations and tests for their descriptors. |
| P1 | Promo enable and kill-switch restoration were one-tap platform-wide writes. | Added explicit confirmation prompts and tests. |
| P1 | Privileged writes could be confirmed against an offline or stale web snapshot. | Confirmation now requires online state and a successful snapshot newer than the configured freshness threshold. The operations workspace stays hidden while signed out; logout and session expiry clear cached operational data. |
| P2 | Web refresh failure/loading was not visible as a clear operator state. | Added inline loading, error and retry states. |
| P2 | The web admin had no practical way to jump between its long operational sections. | Added sticky section navigation and anchors for overview, orders, dispatch, configuration, payments, returns and system controls. |
| P2 | The web admin shell had minimal responsive and keyboard-focus styling. | Added small-screen table overflow, spacing, focus-visible, larger mobile controls and reduced-motion handling. |

## Important design decisions

- `getToken: () => null` in the admin web API client is intentional. The web session is established through an HttpOnly cookie; cookie-authenticated mutations use CSRF protection. The returned access token is used by the WebSocket connection, not stored as a browser bearer token.
- The native admin uses its existing short-lived token storage and shared API client. This branch clears operator-visible state on disconnect; it does not change the underlying authentication contract.
- The admin remains global scope. Store-level inventory is still presented as a facility-scoped operation with explicit facility identity in the UI.

## Verification status

- GitHub source inspection: verified the PR branch is based on current `master` (0 commits behind at creation) and contains 11 admin source/test/documentation files.
- Static source-contract checks: verified the confirmation gates, freshness check, navigation anchors, responsive CSS, incident order lookup, session-expiry observer and sign-out purging. The cookie-session fetch helper has targeted regression tests, and the boot test asserts that signed-out operators cannot see the global operations workspace.
- Local unit tests, TypeScript builds, lint, Android/iOS runtime, keyboard/screen-reader checks and browser visual regression have **not** been executed in this environment. PR #185 CI was attempted twice; `docker`, `integration` and `gate (24)` all failed within seconds with no job steps, logs or artifacts exposed by the connected GitHub interface. Treat CI as an unresolved infrastructure/runner failure, not as a passing verification.
- The latest observed `master` CI run before this branch was created (run 42732015403, 2026-11-10) had failures in `docker`, `integration` and `gate (24)`. The run had no downloadable job log artifact through the connector. Do not attribute those failures to these changes.

## Remaining P1/P2 work

1. Split the 1,500-line admin web renderer into feature sections with per-surface loading/error/empty states. The current patch adds navigation but intentionally avoids a high-risk rewrite.
2. Keep state welfare policy separate from the Bihar-first admin console. The Karnataka-only fee/filing UI has been removed from admin-web; do not apply the Karnataka fee schedule to Bihar. Reintroduce state-specific filing controls only after legal/policy review and a backend per-state rate model.
3. Request-identity guards for the order-detail timeline are implemented in this follow-up; inventory lookup request-identity guards remain open.
4. Add web DOM-level tests for session expiry, stale-write blocking, confirmations and navigation. Existing boot coverage is intentionally shallow. The incident order deep-link/timeline path now has a source-contract regression test, but it still needs an executed test and emulator run.
5. Verify evidence attachment URLs allow only HTTPS and expected storage hosts before using them as image/link sources.
6. Run mobile emulator checks on low-end Android, including offline reconnect, OTP expiry, accessibility scaling, rotation/tablet layout and confirmation dismissal.

## Follow-up implementation — 2026-11-12

**Status:** Partial implementation committed to `master`. Runtime/browser/device verification remains blocked.

### Delivered in this follow-up

- Reframed `apps/admin-web` as an operations workspace with desktop sidebar, mobile section navigation, a clearer sign-in shell and responsive data tables. Existing cookie-session authentication, CSRF behavior, stale-snapshot write blocking and explicit confirmations were preserved.
- Added order search across the loaded order set (order, buyer, store and hydrated item fields), plus Food/Grocery segmentation derived from the linked store contract. The API contract defines `cuisine === null` as grocery; missing store classification stays Unknown rather than being guessed.
- Replaced the order-event status toast with an order timeline panel that renders the authoritative timeline events.
- Added store search and Food/Grocery filters, with explicit availability, intake mode, ETA and delivery-fee fields.
- Added the server-provided inventory summary, recent inventory adjustment history and a facility-scoped reconciliation report. Low-stock count uses the API's policy threshold; the admin UI does not invent a numeric threshold. Reconciliation uses the existing read-only `GET /inventory/:storeId/reconcile` contract.
- Added a support-case workbench using existing list, case-detail, timeline, reply and status-update APIs. Reply, resolve, close and reopen actions require a fresh online snapshot and explicit confirmation. Support list failures have a visible retry state. Message and timeline content is escaped before rendering.
- Replaced the fleet map's fixed Gurgaon demo anchor with a relative scatter plot fitted to current valid GPS fixes. Invalid, stale and future-dated fixes are discarded. This is explicitly not a street map or route view.
- Added INR formatting for order/payment totals and regression coverage for the redesigned signed-out shell, the operations overview, action-impact descriptors and dynamic fleet projection.

### Verification status

- GitHub source/contract inspection: completed for the updated admin renderer, shared API-client types/methods, fleet projection and action-safety modules.
- Source-level consistency checks: passed for the new navigation targets, unique session controls, support/inventory API references, confirmed support actions and dynamic fleet projection.
- Added/updated test source: `main.test.ts`, `fleet-map.test.ts`, and `lib/action-safety.test.ts`. **These tests have not been executed locally.**
- GitHub Actions run `43277429607` (commit `f334efdce02b87cc7ece6107b8914531877d8f39`) failed on `integration`, `docker` and `gate (24)`. A retry (attempt 2) failed in the same jobs. GitHub exposed no job steps; log downloads returned 404. This is an unresolved runner/CI failure, not evidence that these changes passed or failed compilation. Local pnpm build, Vitest, browser visual regression and device checks remain outstanding.

### Remaining product and contract gaps

1. **Admin audit trail and granular RBAC:** no admin-wide audit-log or role-permission listing contract was found in `packages/api-client/src/index.ts`. Do not add a pretend audit-log screen or infer authorization from the frontend. Backend-owned audit events and permission claims need to be defined first.
2. **Platform-wide payouts and settlements:** the API client exposes self-scoped `listMySettlements`, but no admin-wide payout/settlement listing endpoint. The current finance area therefore covers payments, refunds, order-settlement actions and surfaced money exceptions only. Add an admin-scoped endpoint before building a payout ledger.
3. **Regional compliance:** the existing welfare panel still calls the Karnataka compliance contract. Bihar applicability and state-specific policy must be confirmed before changing the state code, fee model or filing workflow.
4. **Fleet geography:** the new point spread avoids the false fixed-city anchor but has no streets, zone boundaries, geocoding or routing. A true Bihar service-area map requires a verified service-area/city-boundary source and a separate map implementation.
5. **Runtime evidence:** verify with the monorepo's actual pnpm commands, DOM-level tests, desktop/tablet/mobile browser screenshots, keyboard/screen-reader checks and low-end Android browser profile before treating the redesign as release-ready.


## Swiggy-inspired Admin product review — 2026-11-13
**Scope:** Platform admin for Faltu grocery/quick-commerce and restaurant delivery only. This review uses public Swiggy partner documentation/store listings, the repository's existing static REA notes, and Faltu's current API route/type contracts. It does not claim access to Swiggy's private admin console or backend.

### Reference patterns and Faltu disposition

| Observable pattern | Faltu disposition | Reason |
|---|---|---|
| Partner order acceptance, prep and handover alerts | Keep in restaurant/kitchen partner surfaces; admin gets queue aging, SLA and escalation visibility | Admin should not perform kitchen fulfilment on behalf of outlets |
| Menu editing, add-ons, item availability and menu photos | Keep partner-owned; admin should inspect marketplace-wide store state and moderation exceptions | Avoid duplicating partner authoring and store ownership |
| Multi-outlet business reports, item-level sales, ratings and complaint response | Already represented in partner API/client surfaces (`getBusinessReport`, `dishRatings`, `listStoreRatings`, store support cases) | Not a reason to build a second partner dashboard in global admin |
| Self-serve campaigns and discounts | Partner owns campaign creation; admin needs policy/abuse review, spend visibility and kill switch | Central console should govern policy, not create ads for merchants |
| Payout/statement visibility | Admin finance exception desk should expose reconciliation anomalies and stale payables, not account destinations or money transfer | Existing payout route limits global attention visibility; PSP execution is intentionally disabled |
| Central complaints/support handling | Keep buyer/rider cases in admin support queue; preserve linked order timeline, response history and SLA | Existing support APIs support this path |
| Service/fleet health and operational incidents | Keep global ops overview, fleet freshness, stuck orders, dispatch queue, inventory discrepancies | Directly affects fulfilment reliability and buyer trust |

Public reference sources checked:
- Swiggy Partner App listing (updated 2026-09-09): menu/photos/add-ons, order management, complaints, ratings, outlet insights, finance, discounts and ads.
- Swiggy corporate description: Food orders are prepared by restaurant partners; Instamart orders are fulfilled through dark stores and delivery partners.
- Swiggy's FY 2024-25 annual report: expansion in Tier 2/3 cities and focus on dark-store utilisation/efficiency.
- Repository REA artifacts: `docs/research/swiggy-ecosystem/RESTAURANT_PARTNER_WORKFLOWS.md`, `PARTNER_DELIVERY_OPERATIONS.md`, `DELIVERY_PARTNER_WORKFLOWS.md`. Treat APK string/manifest findings as observed static evidence, not proof of current runtime screens or private service behavior.

### Delivered in this slice

- Added typed API-client reads for the existing admin/support PSP mismatch endpoint.
- Added a focused API-client test for the exact mismatch endpoint URL and response parsing.
- Reworked the Admin Finance section into Payments + PSP reconciliation mismatches, with empty/error states and retry.
- Added a visible contract-gap notice for stale settlements. The existing `GET /payouts/settlements?attention=stale` route still requires `payeeId` and `payeeType` before reaching its attention branch; the UI does not guess or submit those values.
- Finance UI is read-only beyond the pre-existing refund action. No payout creation, clawback, account snapshot, PSP ingestion or settlement mutation has been added.
- Added clear messaging that rider settlements remain disabled until a reviewed rate card is configured.

### Admin features still worth adding, ranked

1. **P1 — Immutable admin audit log and permission matrix:** define server-owned actor, action, resource, before/after summary, reason, request ID, timestamp and tenant scope. Add admin-only list/search/filter/export with explicit permission checks. Frontend-only logs are not acceptable.
2. **P1 — Global stale-settlement endpoint:** add a dedicated ops route that queries stale READY settlements across payees, returns only minimal safe fields, supports paging/date filters, and tests role denial for non-ops. Do not reuse the self/payee-scoped statement endpoint.
3. **P1 — Finance investigation lifecycle:** after the audit/event contract exists, let authorized finance admins attach a resolution note/reference to a mismatch. Keep reconciliation source rows immutable; resolution should be an audited separate record.
4. **P1 — Marketplace moderation queue:** surface existing `GET /moderation/queue` and review actions only after confirming review policy, reason capture, evidence handling and authorization. Admin web currently does not expose it.
5. **P2 — Outlet performance overview:** optional city/service/period aggregation only after data-quality, timezone, cancelled-order and dark-store-vs-restaurant definitions are stable. Do not duplicate partner owner reports.
6. **P2 — Campaign governance:** aggregate spend/cap/active state and abnormal promotion review; partner remains campaign author. No autonomous spend increase or AI campaign launch.

### Explicitly not recommended now

- Do not add staff scheduling, merchant menu editor, partner invoices, restaurant ratings replies or item-level analytics to global Admin; partner app already owns these flows.
- Do not add AI write actions for refunds, payouts, city configuration or kill switches. A read-only incident summary may be explored after the underlying event/audit contracts exist.
- Do not add route maps, live ETA simulations or new map spend until verified Bihar geofences and service-area boundaries exist.
- Do not add generic chatbot/analytics panels without a trusted source-of-truth metric, owner, freshness contract and operating action.

### Verification status

- Repository/API route inspection and source consistency checks: completed for this slice.
- Unit/build/browser/device verification: not run in this environment. This branch must not be treated as release-ready until `pnpm --filter @faltu/api-client test`, `pnpm --filter @faltu/api-client build`, `pnpm --filter @faltu/admin-web test` and `pnpm --filter @faltu/admin-web build` pass, followed by responsive browser QA.

## Follow-up implementation — 2026-11-13

**Status:** Scope and action-safety corrections committed to a review branch. Build, unit, browser and device verification remain outstanding.

### Delivered

- Removed the admin-web welfare summary and filing controls that were hard-coded to Karnataka. The backend compliance module and its Karnataka rate contract were intentionally left unchanged; Bihar rates and filing policy must not be inferred from that schedule.
- Removed admin-web controls for the deprecated DR module. `docs/modules/dr.md` marks the module removed/deprecated; no replacement API is assumed.
- Removed the stale admin-web gourmet curation, experiment and prescription review panel. Backend/API-client contracts were not deleted as part of this UI cleanup.
- Restricted the developer JWT form to Vite development builds. Production admin access remains on the existing OTP + HttpOnly-cookie + CSRF path.
- Changed the serviceability checker's sample coordinates and explanatory copy to Patna/Bihar. This is sample input only; it does not change configured city coverage or the current city/serviceability contract.
- Added an explicit, high-risk confirmation before rejecting a return. The confirmation states that the order becomes terminal `REJECTED` and no refund is issued; the existing online/fresh-snapshot gate still applies.

### Verification and blockers

- GitHub source inspection confirmed the admin-web no longer references the removed welfare, DR or prescription controls after the patch.
- The rejection confirmation is covered in `action-safety.test.ts` source; tests have not been executed in this environment.
- Latest CI run on the base `master` commit `414b763c76c0cb26f60a92d9f6b92fa45bd6e382` is [run 43394481260](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43394481260). Its `docker`, `integration`, and `gate (24)` jobs failed before runner execution (`runner_id: 0`, zero steps). This is not evidence of a test failure or a passing build; the cause remains unconfirmed.
- A browser session, DOM runtime tests, full `pnpm verify`, screenshots and low-end Android checks have not been run. Do not mark this surface release-ready until those checks pass.

## Local verification — 2026-11-13 (local checkout, master `0b7d9cb5`)

Executed the previously outstanding local checks: app build (`tsc -b && vite build` ✓), app vitest suite (36/36 ✓), and a jsdom signed-in DOM check that drives the OTP login flow and dumps the workspace HTML. Found and fixed two defects the earlier audits missed; both were introduced by the 2026-11-12 workspace redesign:

1. **P1 — signed-in workspace leaked the login form.** The redesigned render made the login card's open/close tags conditional on `!me` but left the form content unconditional; after sign-in, the "We text a code…" copy, the phone input, the Continue button and (in dev) the token textarea rendered inside the workspace between the section nav and the filter bar. Fixed by moving the whole block inside the `!me` conditional. Regression test added: `main.test.ts` signed-in test drives the OTP flow and asserts the form is gone.
2. **P1 — malformed-but-200 `/ops/metrics` or `/ops/alerts` payloads froze the whole console.** `ops-section.render` dereferenced `metrics.velocity` and `breaches` unguarded; the throw happened inside the main render template, so the console kept its previous frame with no error, on every refresh. Fixed by degrading malformed payloads to `null` / `[]` in `load()`, with tests.

Also fixed: three unescaped dynamic `title` attributes (return and inventory IDs) for escaping consistency with the rest of the renderer.

Still open (unchanged from the lists above): full-rerender input loss (unapplied filter text is discarded by the 120 s poll / ws-event refresh), modal keyboard and focus handling (no Escape key, no focus trap or restore), missing `for` attributes on several filter labels, and no executed DOM tests for stale-write blocking. No browser session against a running backend, no device checks and no CI evidence were available for this verification; jsdom and static inspection only.
