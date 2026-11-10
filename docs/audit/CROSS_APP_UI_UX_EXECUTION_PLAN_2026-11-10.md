# Cross-App UI/UX Execution Plan — 2026-11-10

**Status:** Partial — core buyer, rider, partner reliability, dark-store floor-ownership and admin changes have merged; outlet-scope and dark-store data/role follow-ups remain open, and CI/device verification is blocked.

## Goal and product boundary

Raise Faltu's grocery / quick-commerce and restaurant-delivery experience to a coherent, reliable standard by adapting observable Swiggy patterns. This is not a clone exercise. Do not add dine-in, table booking, events, travel, rides or other service verticals. Preserve Faltu's teal brand, product architecture and role permissions.

## Evidence and competitor adaptation

### Publicly documented Swiggy facts
- Swiggy described a reusable design language system in its 23 March 2022 engineering article: semantic tokens, themes, light/dark modes, reusable components and documentation across platforms.
- In an Apple Developer interview dated 1 September 2026, Swiggy's iOS team said it prioritized high-traffic Instamart home/search journeys rather than a full rewrite. It cited slow page loads, hangs on large SKU lists, memory pressure and inconsistent animation as motivating issues; the team reported better responsiveness and consistency, especially on older devices. No numeric performance gain was disclosed.
- Swiggy's official business overview describes Food as restaurant discovery, menu browsing, ordering, payment and delivery tracking; Instamart as grocery/household product discovery fulfilled through merchant/dark-store/rider operations.

### Faltu decisions (hypotheses until measured)
1. Fix first the high-frequency buyer journey: address/serviceability → Food/Grocery context → search/discovery → detail → cart → checkout → tracking/recovery.
2. Keep Food and Grocery visibly distinct. A single visual foundation does not mean identical fields, cards, filters or fulfillment steps.
3. Make the next action, current owner and last confirmed server state obvious on operational screens.
4. Prefer fast, stable lists and predictable navigation over decorative motion, autoplay promotions, heavy blur or complex effects.
5. Adopt reusable semantic patterns, not Swiggy's orange, exact assets, copy, layout or proprietary internals.

## Current implementation and open follow-ups

### Merged into current master

The following changes are present in `master` as of 10 November 2026:

| PR | Surface | Merged work | Remaining verification |
|---:|---|---|---|
| #178 | Buyer mobile + web | Home/service-mode hierarchy, checkout auth continuation and duplicate-submit guard, search request fencing, product/tracking recovery and responsive checkout/address fixes | Exact-head tests/builds, checkout/payment unknown-outcome journeys, search race, address permission/recovery, low-end Android and browser accessibility |
| #179 | Rider | Localized operational/error copy, safer unknown-error fallback, GPS/dispatch/COD recovery copy and delivery workflow refinements | Locale behavior on native/web, GPS permission/loss/staleness, offer expiry, offline ambiguous result, COD reconciliation and physical rider-device safety |
| #180 | Restaurant partner | Last-confirmed menu retention, sync warning/retry, web mutation error recovery, truthful settlement summary, responsive navigation/focus/reduced motion | Background/foreground notifications, outlet switching, session loss and low-end Android |
| #182 | Backend rider recovery tests | Restaurant-food and grocery/dark-store customer-unavailable, re-attempt and return-to-store lifecycle integration tests | Run against guarded disposable PostgreSQL/Redis test infrastructure; tests are authored, not proven passing |
| #183 | Dark-store role ownership | Partner/manager floor actions removed from ops console; picker/packer own claim, pick, quantity and packing work | Verify the role/action matrix in UI and on device; follow-up #191 corrects remaining acceptance visibility gaps |
| #185 | Admin web + mobile | Session-expiry data purge, privileged confirmation/freshness gates, incident deep-link/timeline recovery, responsive controls and focus/reduced-motion improvements | Inventory request identity, evidence URL allow-list, Bihar scope review and low-end Android/browser checks |

Merged does not mean every test or device gate has passed. The exact commands and device journeys listed above remain release requirements.

### Open implementation PRs

| PR | Surface | Change in this follow-up | Current state |
|---:|---|---|---|
| #190 | Restaurant partner mobile | Fail closed when the partner outlet list cannot be verified or has no usable scope; prevent fallback to `listOrders(undefined)` | Draft; test and device verification pending |
| #191 | Dark-store mobile + web | Restore partner/manager/admin accept action visibility; fence stale search/picklist reads; make partial refresh and unknown stock states explicit; disable operations while partial data is stale | Draft; test/build and device verification pending |
| #188 | Documentation | This cross-app plan and evidence/acceptance standard | Draft; documentation-only |

The former dark-store follow-up #187 is closed as superseded by #191. Do not reopen or merge it.

### CI / verification blocker

Repository Actions issue #54 remains unresolved. Recent master and PR workflow attempts completed with failures before a runner was assigned: affected jobs report `runner_id=0`, empty runner names, zero steps and no downloadable logs. No repository command executed. This is an infrastructure-unknown result—not a passing gate and not evidence of a source regression. A maintainer with repository Actions/billing settings access must restore runner allocation before code PRs can be validated.

## Cross-app implementation checklist

### Buyer
- Address: selected saved address and serviceability state must be explicit; denied permission, missing pin and unsupported area need distinct explanations and next steps.
- Mode: Food/Grocery mode must remain consistent through navigation, search, cart and checkout. Never merge incompatible merchant/store carts silently.
- Search: debounce without allowing stale results to overwrite newer queries; show suggestion/loading/real-zero/error/offline states distinctly; preserve query when returning from details.
- Food details: show truthful delivery estimate, cuisine, availability, menu category navigation, option/variant/modifier constraints and out-of-stock state.
- Grocery details: show pack/volume/unit price, quantity cap, stock freshness, substitution preference and unavailable state.
- Cart/checkout: authoritative price quote, fees/tax/discount qualification, delivery address and payment method visible before submit; lock duplicate taps; reconcile unknown payment outcomes before retry.
- Tracking: server-authoritative timeline, last-updated time, stale indicator, useful support/cancel action only when policy permits.

### Restaurant partner / kitchen
- Surface new paid orders clearly with sound/vibration only where permissions and platform allow; do not rely on color alone.
- Separate accept/reject and preparation progress from picker/packer-only operations.
- Make menu/catalog sync timestamp, stale/error state and retry explicit. Preserve last confirmed data but label it stale.
- Keep restaurant availability, item availability and prep-time state scoped to the selected outlet.
- Clarify settlement summaries versus itemized statements; never fabricate fee/tax detail.

### Picker / dark-store
- The dedicated picker/packer app owns claim, scan, quantity, substitution, quality, pack and handoff actions.
- Use scan confirmation, short-pick and substitution exceptions with manager approval as defined by current APIs.
- Fence asynchronous reads by order/store/query identity. A late response must not replace the selected order's data.
- Show offline/stale queue state and do not permit mutations when ownership/freshness cannot be established.

### Rider
- Prioritize next task, navigation handoff, pickup/dropoff evidence and one-handed use.
- Show GPS permission, GPS freshness, offline and location-uncertain states explicitly.
- Distinguish offer expired/taken, pickup code invalid/expired/used and ambiguous network result.
- For ambiguous completion/COD requests, reconcile saved/server state before retry; never create a duplicate cash receipt or mark delivered without server confirmation.
- Never expose unnecessary customer personal data or encourage unsafe phone interaction while moving.

### Admin / support / manager
- Hide privileged workspace data until session is valid; clear sensitive cached data on logout/session expiry.
- Show snapshot freshness and data source. Optional endpoint failure is not a valid empty list.
- Confirm high-impact operations with target, impact, irreversible consequences and permission context.
- Block privileged mutations offline or against stale snapshots where the action depends on current state.
- Keep incident deep links, search and timeline retry useful for records outside the first queue page.
- Use responsive tables, keyboard focus, readable density and PII minimization.

## Shared experience requirements

- One semantic token vocabulary, with explicit mapping from each app's runtime theme to current shared tokens. Do not bulk-edit shared tokens or component APIs without tracing all consumers.
- Light/dark mode; sufficient contrast; status text/icons as well as color; visible focus; keyboard support on web; accessible labels and screen-reader order.
- Minimum 44×44 pt/dp primary interactive targets, system font scaling, safe-area support and line wrapping for Devanagari/Latin mixed copy.
- Every async surface needs loading, success, empty, failure, retry and stale/offline behavior appropriate to the task.
- Prevent duplicate writes, stale-response races and optimistic UI that contradicts server truth.
- Fixed image aspect ratio, bounded image dimensions and fallback; long lists must be profiled with realistic SKU/menu counts.
- Reduced motion; no auto-advancing content; no heavy blur/parallax on low-end Android.
- Localization status must be reported per app and journey. Do not claim Bhojpuri/Maithili/Urdu support based on isolated strings or a language selector.

## Severity and acceptance

**P0:** wrong money/order state, unauthorized action, duplicate payment/fulfillment, privacy leak, unsafe rider flow. Block release.

**P1:** broken critical journey, stale or misleading inventory/catalog/status, no recovery from network/session failure, unserviceable checkout, unusable key screen/accessibility blocker. Fix before release.

**P2:** visual hierarchy, responsive polish, non-critical copy and efficiency improvements. Schedule after correctness/reliability.

Every code change must include:
1. Exact source path, user impact and root cause.
2. Regression test that fails before the fix and passes after it.
3. App-specific tests/build/typecheck/lint and current-head CI.
4. Browser/device matrix: narrow phone, tablet where supported, low-end Android, large text, TalkBack, reduced motion, offline/reconnect.
5. Screenshots or video of critical journeys and explicit unresolved gaps.

Do not infer success from authored tests or PR descriptions. Record command, revision, exit code and workflow URL. A workflow failure with no runner/steps is **unknown infrastructure**, not a code pass or code regression.

## Merge and execution order

1. Restore GitHub Actions runner allocation for the repository (issue #54); confirm a current `master` run executes real job steps.
2. Run the focused mobile/web tests, package builds, typecheck and lint for PRs #190 and #191 on their exact heads.
3. Verify partner outlet isolation, dark-store role permissions and asynchronous data recovery against the current API authorization matrix.
4. Run full `pnpm verify` after integration; execute PostgreSQL/Redis integration only against a dedicated guarded disposable test database.
5. Complete the responsive browser and low-end Android matrix, including TalkBack, large text, offline/reconnect, session expiry and outlet/store switching.
6. Merge only when the exact current head has green executable gates and no unresolved P0/P1. Keep source PRs draft while any gate is unknown.

## Source references

- Swiggy Bytes, 23 March 2022 — Design Language System: https://medium.com/swiggy-bytes/swiggy-design-language-system-1ef9cca11186
- Apple Developer, 1 September 2026 — Swiggy native migration: https://developer.apple.com/news/?id=o5spbekm
- Swiggy official business overview — Food and Instamart workflow descriptions: https://www.swiggy.com/corporate/our-business/
- Repository research: [SWIGGY_UI_UX_PATTERNS.md](../standards/SWIGGY_UI_UX_PATTERNS.md)
- Repository audit standard: [UI_UX_AUDIT_STANDARD.md](./UI_UX_AUDIT_STANDARD.md)
