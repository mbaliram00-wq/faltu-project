# Restaurant Partner UX Refresh — 2026-11-18

**Status:** Partial

## Goal

Refresh Faltu's restaurant-partner web and mobile presentation using workflow patterns observable in restaurant-partner products, while keeping the Faltu identity and existing backend contracts. This is a presentation and design-system change, not a claim of full Swiggy feature parity.

## Evidence boundary

- **Public product fact:** Swiggy's official Partner App listing describes order management, menu updates, customer complaints, performance/financial information and promotional tools. Source: [Swiggy Partner App on Google Play](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp), checked 2026-11-18.
- **Faltu source fact:** current repository code already implements role-scoped order lanes and actions, intake controls, multi-outlet scope, menu editing/recovery, business reports, ratings/feedback, finance summaries, complaints/support and notifications. These are source-level capabilities; this review did not authenticate against live partner accounts.
- **Historical research only:** earlier Faltu REA notes describe a partner APK artifact and public web observations captured in October 2026. They are not proof of current Swiggy production internals.
- **Unknown:** Swiggy's private component system, backend APIs, ranking/dispatch logic, operational policies and current authenticated screen details. No proprietary code, assets, credentials or branding are copied.

## Changes in this refresh

1. **Web work area:** replaced the narrow fixed-width layout with a wider responsive two-column console. The section rail stays visible on desktop and becomes a horizontally scrollable rail on smaller screens.
2. **Order board fit:** table content can scroll inside its card on narrow screens rather than forcing the whole page wider. Core order actions and status meaning remain server-owned.
3. **Faltu identity:** removed the Swiggy-orange override from the partner web palette and restored the shared Faltu light/dark accent tokens. The lane chips and primary controls derive their foreground from semantic token pairs.
4. **Mobile visual hierarchy:** the restaurant app now uses the shared Faltu light/dark palette, larger rounded cards and more legible KPI value/label sizing.
5. **Partner sign-in:** retained phone → OTP, server-provided OTP policy, inline errors and disabled/loading states. Updated the accent, copy and background to Faltu-owned values; renamed the old Swiggy-specific token exports.
6. **Regression guardrails:** added web and mobile source-contract tests for brand-token use, responsive navigation, touch sizing and component hierarchy.

## Explicit non-changes

- No new API endpoints, database fields, permissions or package dependencies.
- No client-owned order status transition or duplicate order state machine.
- No change to outlet-scoping or stale-menu recovery behavior.
- No dine-in, table booking, grocery operations or unrelated services were added to this partner app.
- No dead links were added for unimplemented services, discounts, refunds, KYC, staff administration or live rider maps.

## Verification

The changes were authored through GitHub's repository API because a local checkout and shell were not available in this session.

- Source and existing package scripts were inspected before edits.
- New visual regression tests were added to both partner packages.
- **Not executed here:** Vitest, TypeScript build, Vite build, Expo build, full repository verification, browser visual review, Android emulator, TalkBack or physical-device tests.
- Pull-request CI and real-device checks must pass before merge. Validate at minimum a desktop viewport, a 360–400 dp Android viewport, light/dark modes, keyboard navigation, and reduced-motion preference.

## Follow-up checks before release

- Verify the sticky web section rail does not obscure anchor targets or keyboard focus.
- Review order-table overflow and high-density kitchen tickets at 360–400 dp.
- Check all partner roles (partner, manager, kitchen, admin) retain their current visibility/permission rules.
- Verify auth button text contrast in both themes and the 44 dp target sizes on an Android device.
- Capture screenshots using seeded, non-production orders; never expose real customer data in artifacts.


## Second-pass product and interaction review

### Observable reference patterns and Faltu decisions

- **Operator-first order handling (public product fact):** Swiggy's partner product publicly documents order receipt/management. Older public release notes also describe a single operator view for accepting and tracking orders under preparation. **Faltu decision:** keep the live order board as the operational centre; prioritise NEW orders and expose the next valid action, prep-time entry and item-level unavailability handling without bypassing server state transitions.
- **Owner/operator separation (public product fact):** Swiggy's listing describes owner-only access to business metrics. **Faltu decision:** preserve the existing role gates so kitchen staff focus on fulfilment while partner/manager roles access business, finance and outlet administration. Never hide a forbidden API failure as an empty data state.
- **Multi-outlet oversight (public product fact):** Swiggy describes consolidated outlet snapshots. **Faltu decision:** use explicit outlet scope, identify the outlet on each order when multiple outlets are visible, and invalidate stale outlet-scoped data on scope changes.
- **Menu control (public product fact):** Swiggy documents item photos, prices and add-ons. **Faltu decision:** retain distinct item/add-on editing, clear listed/unlisted state, and read-only stale-menu recovery when the latest catalog cannot be confirmed.
- **Feedback and complaints (public product fact):** Swiggy documents ratings and complaint views. **Faltu decision:** keep ratings and support cases separate from urgent order actions; surface unresolved cases and recovery actions without mixing them into the kitchen queue.
- **Business and finance insights (public product fact):** Swiggy documents item performance, revenue trends, promotions and financial information. **Faltu decision:** show only metrics supported by Faltu API responses; never fabricate benchmark data or payout states.

### Verified second-pass defect and fix

- **P1 — Desktop workspace width was accidentally capped:** the earlier 94rem workspace rule was overridden later by a more specific `#restaurant-main.wrap { max-width: 58rem; }` declaration. This defeated the intended wide order-operations layout despite the earlier width rule. Removed the conflicting cap and added a regression assertion that rejects the 58rem override. This is a source-inspected fix; visual confirmation still requires a browser run.

### Interaction quality gates

1. **New order urgency:** visible NEW count, repeat alert while unaccepted, clear accept/reject action, prep time and a stale-version recovery path. Sound must be user-mutable and must not be the only signal.
2. **Order correctness:** item modifiers, quantities, dietary labels, customer notes, delivery notes and bill breakdown must remain inspectable before fulfilment actions. Destructive/refusal actions require an explicit reason; item unavailability must target selected lines only.
3. **Outlet safety:** outlet identity must remain visible in multi-outlet mode. A scope switch must clear old rows immediately and ignore late responses from the previous outlet.
4. **Data confidence:** distinguish loading, confirmed empty, stale/read-only, permission denied, offline and retryable failures. Never render a failed fetch as zero revenue, zero complaints or an empty menu.
5. **Small-screen operations:** preserve 44 dp minimum targets, horizontal containment for dense order details, safe-area spacing and keyboard avoidance. Validate on 360–400 dp Android widths and low-memory devices.
6. **Accessibility:** labels for icon-only controls, visible focus, screen-reader announcements for new orders/status changes, semantic status text and reduced-motion support.
7. **Localization:** keep labels externalized; prepare Hindi first and Bhojpuri/Maithili terminology review with actual restaurant operators before adding voice-led flows.

### Prioritised next work (not claimed as implemented)

| Priority | Recommendation | Decision | Reason |
|---|---|---|---|
| P0 | Resolve red CI and run partner web/mobile builds and tests | Must do | Current PR cannot be release-approved without verification |
| P1 | Real-device order-board usability test with kitchen staff | Adopt | Order acceptance latency directly affects cancellations and fulfilment |
| P1 | Audit every loading/empty/stale/offline/permission state across screens | Adopt | Prevents operators acting on misleading data |
| P1 | Add event/alert observability for missed new-order notifications | Test | Reliability matters more than decorative UI polish |
| P2 | Hindi labels and operator terminology study in Bihar | Test | Local comprehension benefit; avoid unvalidated translations |
| P2 | Conversational AI for metrics/menu/payout queries | Defer | Requires trustworthy analytics, permissions and audited write actions first |
| P3 | Competitor-style ads/marketing console expansion | Defer | Not core to order fulfilment; can increase partner complexity and support cost |

### Evidence limits

The public app listing and Swiggy's public materials establish feature categories, not exact current screen layouts, private navigation implementation, APIs, dispatch logic, SLA policies or internal design tokens. Faltu's implementation decisions above are based on the repository's actual UI and API client contracts. No claim of pixel-level Swiggy parity is made.
