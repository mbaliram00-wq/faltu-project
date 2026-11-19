# Restaurant Partner UX — REA and implementation update

**Date:** 18 November 2026  
**Status:** Draft implementation; verification incomplete  
**Scope:** Restaurant delivery partner web and mobile only

## Objective

Use public, observable restaurant-partner product workflows as research input, then improve Faltu's own restaurant operations experience. This is not a claim of full Swiggy parity. No Swiggy brand assets, proprietary source, credentials, or private APIs are copied.

## Evidence and confidence

### Public Swiggy product facts

- The [official Swiggy Partner App Play Store listing](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp), checked 18 November 2026 (listing last updated 14 November 2026), advertises phone-based access, order handling, menu changes including photos/prices/add-ons, customer complaints, ratings and feedback, sales/item insights, financial information and promotional tools.
- Swiggy's [Market Intelligence dashboard article](https://blog.swiggy.com/2024/07/29/introducing-swiggys-market-intelligence-dashboard/) dated 29 July 2024 describes overview, business, operations, funnel and spend reporting. This is historical public product information, not proof of the current partner-app screen design.

### Faltu source facts

Checked master and the active PR branch. Source inspection confirms these implemented surfaces:

- **Web:** live order board and server-owned transitions; intake and rush-hour actions; outlet scoping/switching; menu editing with stale-menu recovery; business reports; ratings and replies; finance summary; store-scoped support cases; Spark; notifications; partner/admin campaign management.
- **Mobile:** Orders, Business, Menu, Ratings and More; order alerts and live refresh; outlet selection/switching; owner/manager staff roster operations; campaign controls; payout statements/export; complaints and support case create/reply/resolve; language and theme controls.
- **Existing API contracts:** the mobile app already uses getStoreSupportCases, createStoreSupportCase, replyStoreSupportCase and patchStoreSupportCase. The web implementation in this PR calls those same API-client methods with the current store scope. No endpoint or database change was introduced.
- **Role evidence:** mobile's owner-role set is partner/manager/admin; kitchen has restaurant order operations but not owner finance, staff, menu or support-management access. Payout statements are fetched for the authenticated partner and checked against the JWT subject.

These are repository-source findings. They do not prove live production data, backend deployment parity, or behavior on a real partner account.

### Historical REA only

Earlier repository research under docs/audit/rea-swiggy-restaurant-partner-uiux-2026-10-29.md and docs/research/swiggy-ecosystem/RESTAURANT_PARTNER_WORKFLOWS.md records public web observations and a historical APK artifact. Treat those as dated research snapshots, not current Swiggy production facts.

### Unknown

Swiggy's private design system, source code, backend contracts, dispatch/ranking logic, internal operational policies and authenticated production details are not known. Public screenshots/listings do not reveal those internals.

## Findings and changes in this PR

### 1. Responsive Faltu web workspace

- Replaced a narrow layout with a wider two-column workspace.
- Desktop section rail remains visible; mobile rail scrolls horizontally.
- Kept order tables inside their cards with horizontal overflow rather than widening the whole screen.
- Added anchor offsets, visible focus styles, reduced-motion handling and 44 px web controls.
- Restored shared Faltu semantic teal/light-dark tokens instead of a competitor palette.

### 2. Correct, permission-aware web navigation

The earlier rail used duplicate destinations and described an order-board filter as “Manage Outlets & Staff”. The filter only selects authorised outlets for the current board; it is not a staff-management screen.

- Replaced that rail with Faltu-owned section labels.
- A link is rendered only when its target section is currently present for the signed-in role/scope.
- Added active-section state while scrolling and on link selection.
- Kitchen staff do not get the owner business-insights link; campaign, finance, support, menu and outlet links remain governed by the existing available surfaces.
- The real staff roster (add, pause/resume, remove) remains in the existing mobile owner area. This PR does not pretend that the web scope picker manages staff.

### 3. Web support inbox now matches the existing mobile workflow

Previously the web surface was a read-only complaints table, while mobile already supported the store case lifecycle.

- Added a store-scoped case list with status, intent and recent message history.
- Added reply, resolve and create-case actions using existing API-client methods already used by mobile.
- Added input limits, escaped server content, draft retention across re-renders and draft clearing on outlet change/sign-out.
- Added explicit loading-error messaging and Retry. A failed read is not rendered as an empty inbox.
- A previously confirmed case list is retained only for the same user, role and outlet; it is cleared when that scope changes.
- Support reads and writes are limited to partner/manager/admin roles and a selected store. Kitchen does not load the owner support inbox.

### 4. Finance role and failure-state correction

The settlements endpoint is self-scoped to the authenticated partner; mobile requests it only for the partner role and validates settlement ownership.

- Web now renders the payout summary only for the partner role.
- A failed statement read is distinct from an empty statement list and offers Retry.
- The page explicitly avoids presenting a failed read as a zero balance.
- Detailed itemised fee/tax reconciliation is still not available in this web view; no derived values were invented.

### 5. Mobile touch-target improvements and Faltu copy

- Shared compact mobile buttons now have a 44 dp minimum height.
- Order filters, menu tabs and rating-range chips have 44 dp minimum height.
- Increased bottom-navigation labels slightly for readability.
- Replaced the Swiggy-specific “Growth Buddy” visible label with Faltu's “Business Insights” (and a Hindi label: “कारोबार की जानकारी”).
- Kept the existing staff, payout, order and support workflows intact.

## Explicit non-changes

- No new API endpoints, database fields, package dependencies or order-state transitions.
- No changes to OTP policy, authentication/session mechanics, outlet authorization or server-owned order status transitions.
- No new dine-in, table booking, grocery/dark-store, or unrelated workflows in the restaurant app.
- No new web staff CRUD surface; mobile staff roster remains the existing source-backed path.
- No claim that web settlement details reconcile every deduction or tax item.

## Second deep-pass update — 19 November 2026

### Public product signal

The Google Play listing for the Swiggy Partner App was checked on 19 November 2026; its listing reports an update on 18 November 2026. Publicly documented capabilities include order handling, menu/photo/price/add-on management, customer issues, ratings, sales/item insights, finance and promotions. Recent partner reviews mention support responsiveness and menu/outlet operations, but those are individual reports, not evidence of overall defect rates.

- [Swiggy Partner App — Google Play](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp)
- [Swiggy Market Intelligence dashboard article — 29 July 2024](https://blog.swiggy.com/2024/07/29/introducing-swiggys-market-intelligence-dashboard/)

### Guided Faltu Help Centre on web and mobile

The highest-value next gap was issue intake and case follow-up rather than another analytics card.

- Added one shared topic catalogue in `packages/utils/src/partner-support.ts` for Orders & delivery, Menu & item visibility, Payouts & settlements, Outlet & account access, and App or technical issue.
- Shared helpers build a category-prefixed subject (capped at 120 characters) and a category-labelled message with readable line breaks. The existing API exposes subject/message but no typed partner-topic routing field; therefore topic labels are included in the case content for support context. This UI does **not** claim automatic routing to a backend queue.
- Web Help Centre now has category cards, guidance, case counts, All/Open/Resolved/Closed filters, search across subject/ID/intent/messages, the latest five messages, and separate failed-read/retry state.
- Mobile Help Centre now has the same five categories, English/Hindi topic labels and guidance, search and status filters, latest four messages, privacy reminders and a separate failed-read state. Existing order-escalation prefill selects the Orders & delivery topic.
- Both surfaces keep the existing case create/reply/resolve API calls. There are no new endpoints, schema changes, response-time promises or invented support statuses.
- Support snapshots remain scoped to authenticated subject, role and outlet. A failed refresh retains only a snapshot from that same scope; account/outlet changes clear it.

### Privacy and usability

Guidance tells partners not to include passwords, OTPs, UPI PINs, bank details or access tokens. Payout cases ask for a settlement week/reference; menu cases ask for item/category names; technical cases ask for device/screen/reproduction steps. Inputs have explicit length limits. These are prompts, not automated redaction; a future backend privacy control must be separately designed and tested.

### Additional regression coverage

- `apps/restaurant-mobile/src/partner-support.test.ts`: supported category set, unknown category handling, secret-sharing warnings, subject length and message formatting.
- `apps/restaurant-mobile/src/i18n.test.ts`: EN/HI Help Centre and privacy/error labels.
- `apps/restaurant-mobile/src/partner-design-system.test.ts`: support topic, case search, scope recovery and privacy surface expectations.
- `apps/restaurant-web/src/partner-design-system.test.ts`: shared topics, search/filter hooks, five-message history and category styling.

The helper test exposed and fixed a double-escaped newline bug before this update. No test execution result is claimed until the repository workflow reports it.

## Remaining product/engineering gaps

1. **Settlement reconciliation:** web still presents weekly gross/deductions/net only. Before expanding it, define a backend-backed itemised reconciliation contract and reconcile every number with the payout ledger.
2. **Web staff management:** mobile has staff operations; the web console currently does not. Add only if the web experience is a required operator workflow and its exact role/permission contracts are tested.
3. **Read freshness across every panel:** order and menu sync have more mature recovery than some report, notification and rating reads. Continue distinguishing loading, stale, empty and failed states rather than defaulting failed reads to zero/empty.
4. **Real-device UX:** verify 360–400 dp, low-memory Android, keyboard overlap, TalkBack, dark/light themes and network loss during order/support actions.
5. **Operational telemetry:** measure order-action latency, failed refresh rate, support reply failures and notification delivery/acknowledgement. Avoid adding expensive tracking until the event definitions and retention policy are clear.

## Verification and release gate

Changes were authored via GitHub repository APIs because a local checkout/shell was unavailable in this session.

- Source/package scripts and current components were inspected before editing.
- Regression tests were added/extended for navigation anchors and visibility, Faltu tokens, partner-only finance states, scope-safe support/help-centre behavior, shared topic formatting and privacy prompts, English/Hindi copy, and mobile touch targets.
- **Not run locally:** Vitest, TypeScript, Vite, Expo, browser screenshots, Android emulator/device, TalkBack or full monorepo pnpm verify.
- Latest checked head on 19 November 2026: `b2bed9256809fabc32391965b7e761e497c01f57`. **CI #2457 failed** (gate, integration and Docker); **Security #214 failed** (secret-history scan, production dependency audit, dependency review, container vulnerability/SBOM); **Mobile CI #759 failed**, including restaurant-mobile typecheck/tests and Android build plus failures across the other mobile workspaces.
- The GitHub job list exposes conclusions but no step records. Job-log downloads return Azure `BlobNotFound`; exact failing commands and annotations could not be inspected. The cause may be in the shared monorepo/workflow or in individual workspace checks; this cannot be determined from the available evidence. Do not treat the broad failure pattern as proof of a baseline issue or as proof that this PR caused every failure.
- Re-check the live PR status before acting; later commits create new workflow runs.
- CI, Security, and Mobile CI must pass on the final head before merge. Check both restaurant web and restaurant mobile directly; do not treat unrelated monorepo failures as proof that these changes pass or fail.
- Keep this PR in draft until required checks are green and a reviewer has manually checked the partner/manager/kitchen/admin role matrix.

## Minimum manual release matrix

- Web desktop 1280 px and mobile web 360–400 px; keyboard navigation and active nav anchors.
- Mobile Android low-end device, portrait, light/dark, TalkBack, 44 dp controls and keyboard-open support forms.
- Partner: multi-outlet scope, intake, menu, business insights, campaigns, support create/reply/resolve, finance.
- Manager: own-store order/menu/support/insights where permitted; no partner-self payout view or partner-only outlet/campaign controls.
- Kitchen: order actions only, no owner menu/support/staff/finance/business analytics.
- Admin: existing admin-authorised controls, without broadening outlet scope.
- Network loss during refresh, support reply and resolution; verify retry and that no failed read looks like a confirmed empty/zero state.
