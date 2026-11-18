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
