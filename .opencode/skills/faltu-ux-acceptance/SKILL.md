---
name: faltu-ux-acceptance
description: Use when refining or testing Faltu buyer, restaurant, picker/dark-store, rider and admin mobile or web screens; cover all states, accessibility, Bihar localization, low-end Android and role-safe recovery.
---

# Faltu UX acceptance

Work on one named app, role and workflow. Mobile UX owns screens; Frontend Web owns browser screens; Mobile Platform owns native configuration; Test Automation owns automated tests; QA independently validates. The root AGENTS.md and each profile's permissions override this skill.

## Establish the actual surface

Read implemented navigation/routes, components and state, API clients, session/store switching, permission gates, existing tests, scripts and theme usage. Cross-check docs/UI_UX_SYSTEM.md, docs/ACCESSIBILITY.md, docs/PERFORMANCE_BUDGET.md and docs/IMPLEMENTATION_STATUS.md. Do not mistake a mock screen, design spec or unmounted API for a working feature.

Record the user task, current friction, Food versus Grocery mode, supported languages, hardware/network constraints and a measurable outcome. Do not add unrelated services, speculative AI, heavy animation or new map vendors for appearance alone.

## Repo-specific app and build contract

The current app directories include five Expo mobile clients: `buyer-mobile`, `delivery-mobile`, `restaurant-mobile`, `dark-store-mobile` and `picker-mobile`, plus separate Vite web clients. Use the exact target app's `package.json` and routes; legacy role-app documentation may describe removed or consolidated apps. An app name in a historical acceptance report is not proof the package still exists.

For mobile, `pnpm --filter @faltu/<app> build` currently means TypeScript checking for the named Expo app, **not an APK or a device launch**. Buyer mobile has separate `test` and `test:tsx` scripts; other role apps may have only `test`. A native APK requires a configured Android build plus install and completed physical/emulator journeys. For Vite clients, use their own `build` and `test` scripts. Check the scripts again at the exact revision before execution.

If a buyer flow still imports a legacy PSP client, separate its UI dead-code removal from historical payment/ledger retention, and obtain Payments review before changing the checkout contract.

## Screen/journey state matrix

- Entry: fresh install, returning user, expired session, changed role/store, deep link, permissions granted or denied.
- Data: loading, empty, partial, stale, no results, invalid input, error, timeout, retry and recovery.
- Network: slow/mobile data, offline, reconnect, app background/resume, process death, duplicate tap and reordered responses.
- Commerce: unavailable menu/SKU, checkout stock or serviceability rejection, price/fee change, payment pending/unknown/failed, cancellation/refund pending and honest tracking.
- Trust: preserve valid selections; never present an unverified payment, rider assignment or inventory reservation as completed.

Restaurant human acceptance/kitchen prep and grocery auto-accept/picking are different workflows. UI status must use shared canonical order mapping, not a duplicate enum.

## Quality bar

- Low-end Android: inspect startup latency, memory, image sizing, lists/virtualization, input responsiveness, battery and bundle cost; evaluate against real repository budgets, not invented benchmarks.
- Accessibility: TalkBack/VoiceOver focus and semantics, dynamic fonts, readable contrast, touch target sizes, reduced motion, validation/error announcements and usable payment/retry buttons.
- Localization: test implemented Hindi and supported regional language strings, truncation, numerals, units and addresses; do not claim Bhojpuri/Maithili/Urdu completeness without evidence.
- Privacy: session expiry, cross-role and cross-store denial, stale requests after logout, masked personal data and secure client storage.

## Handoff

Specify changed screens, before/after task behavior, affected routes/contracts, accessibility and performance decisions, negative scenarios and observed KPI. QA reports PASS/FAIL/BLOCKED/NOT RUN separately for static checks, web, emulator and physical Android. A connected but locked device or screenshots without completed actions do not count as device acceptance. Include device/OS, build identifier and run steps when a device check was actually performed.
