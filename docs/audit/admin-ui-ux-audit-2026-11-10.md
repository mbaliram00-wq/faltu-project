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
2. Replace hardcoded Karnataka welfare compliance controls and prescription review flows with a Bihar/India-relevant policy decision. Do not silently change region codes or delete endpoints until backend product scope and legal requirements are confirmed.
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


## Admin control-plane foundations — 2026-11-13

**Status:** Backend and Admin Web implementation committed to a review branch. Build, tests and runtime verification remain outstanding.

### Delivered

- Added append-only `AdminAuditEvent` storage, indexes and a PostgreSQL trigger rejecting UPDATE/DELETE. There is deliberately no User foreign key so the audit survives account deletion.
- Mounted admin audit capture after global session/authentication guards. Admin POST/PUT/PATCH/DELETE attempts write a `STARTED` row before the route handler runs. If the initial write fails, the operation is blocked with `503 AUDIT_UNAVAILABLE`. A second append-only event records the final HTTP outcome; if outcome recording fails, the original STARTED record remains. Reads and non-admin writes are excluded.
- Added `GET /admin/audit` with bounded limit and actor/resource filters. The API only exposes normalized resource families; request bodies, query values, URL path identifiers and payout destination data are excluded.
- Fixed `GET /payouts/settlements?attention=stale` so admin/support can call the global attention mode without a fake payee ID. The service returns a restricted projection without payee IDs, order IDs or payout details and excludes settlements with non-failed payouts. Unknown payee types are omitted.
- Added Admin API-client methods and contract tests for stale settlements, PSP mismatches, audit events and moderation queue/review operations.
- Added Admin Web Finance, Audit Log and Marketplace Moderation panels with bounded reads, empty/error/retry states, confirmation-gated moderation actions, and responsive table containers.
- Extended signed-out boot assertions so audit and moderation workspaces are not rendered until an authenticated admin session exists.

### Security / operational decisions

- Audit capture fails closed for admin mutations when the initial durable event cannot be persisted. This may temporarily block admin writes during database/audit storage degradation; it is safer than silently permitting an unaudited privileged mutation.
- Audit entries contain actor ID, HTTP method, normalized resource family/route, outcome/status, correlation ID and timestamp. They intentionally do not contain before/after payloads, customer PII, order/payment IDs embedded in paths, or sensitive financial data. This gives reliable operator attribution but does not yet identify the exact target row; request ID is the correlation seam to structured server logs.
- Audit read route is admin-only. Moderation read/review routes keep the existing admin authorization; every review action requires explicit client confirmation.
- Stale settlement queue is monitoring only. No payout creation, clawback, destination editing, PSP transfer or settlement mutation was added.
- Retention/archival for append-only admin audit events is not yet implemented and must be reviewed before long-term high-volume operation.

### Required verification

- Run `pnpm --filter @faltu/db build`, Prisma validation/generation and the new migration against a dedicated disposable test database.
- Run focused tests: `pnpm --filter @faltu/modules/payout-settlement test`, `pnpm --filter @faltu/monolith test` (confirm current script availability), `pnpm --filter @faltu/api-client test`, `pnpm --filter @faltu/admin-web test`.
- Run app-specific builds for API client, monolith and admin-web, plus API contract checks.
- Run authenticated browser QA for audit success/failure events, audit storage outage (503 blocks mutation), filter/read behavior, stale settlement privacy, moderation actions, session expiry, mobile table overflow and accessibility.
- CI runner availability is an existing blocker; do not mark the PR ready or merged until the checks execute on the exact head revision.
