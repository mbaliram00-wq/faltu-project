# Faltu UI/UX System Audit

**Last Updated:** 2026-11-10  
**Status:** Partial — cross-app acceptance contract; implementation and device verification remain app-specific.

> This document is an execution standard, not proof that every app or locale implements every requirement. Source, tests and runtime evidence win. See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md), [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md), [ACCESSIBILITY.md](../ACCESSIBILITY.md) and [LOCALIZATION.md](../LOCALIZATION.md).

## Product boundary

Faltu supports grocery / quick commerce and restaurant ordering with delivery. Do not add dine-in, table booking, events, travel, rides or unrelated services. Food and Grocery remain distinct fulfilment modes wherever availability, assortment, customization, preparation, picking or delivery rules differ.

## Evidence labels

Every audit finding and implementation report must use one of:

- **Verified in source:** directly supported by current code, contract or test source.
- **Verified by automated execution:** the exact command ran successfully on the exact revision; include command, exit code and CI/run link where available.
- **Verified on device/browser:** the named device/browser, OS/version, viewport, network profile and user journey were exercised.
- **Documented target:** present in a spec or design document, not proven live.
- **Inference / hypothesis:** plausible recommendation requiring validation.
- **Unknown / blocked:** access, execution, test data or device evidence is unavailable.

A test file is not a passing test. A component is not a complete user journey. A workflow marked failed with no runner steps is an infrastructure-unknown result, not evidence of a code regression or a successful code check.

## Surface inventory and ownership

Audit each real app independently. At minimum, map the buyer, restaurant partner/kitchen, rider/delivery, picker/packer/dark-store, support, manager and admin surfaces that exist in the current workspace. Include web and native implementations separately. Supplier and onboarding work is in scope only where current product implementation and rollout say so.

For each surface, record:

1. Primary user, context, top tasks and cost of an incorrect action.
2. Entrypoints, navigation, screen inventory and critical end-to-end journey.
3. Source of truth for each displayed field and each mutation; server-owned state must not be simulated locally.
4. API callers, state ownership, refresh/poll/socket behavior and request cancellation.
5. Loading, first-load failure, refresh failure, empty, filtered-empty, partial, stale, offline, permission-denied, session-expired, conflict, timeout and retry states where applicable.
6. Accessibility, localization, responsiveness, device performance and test coverage.
7. Findings ranked by severity with evidence, user/operational impact, exact source path, recommended fix and acceptance test.

## Shared visual and interaction foundation

- Prefer existing semantic tokens and shared components. Verify actual imports/exports and runtime consumers before changing tokens or extracting components.
- Do not create a second design system. Shared token/component API edits require impact review across all consumers and explicit approval according to AGENTS.md.
- Keep one brand foundation but allow role-appropriate density and platform-native behavior. Buyer discovery cards should not dictate time-critical rider or picker interfaces.
- Establish consistent semantic meanings for page/surface/text/border/action/focus/success/warning/error/scrim; never encode status by color alone.
- Preserve light/dark readability, visible keyboard focus on web, system font scaling, safe areas and minimum 44×44 dp/pt primary touch targets.
- Use stable layouts and text that accommodates Hindi/Devanagari expansion; avoid fixed widths based on English strings.
- Avoid auto-advancing content, decorative motion, heavy blur/parallax, excessive badge colors and promotional content that obstructs the primary task.
- Images need fixed layout bounds, meaningful alternatives where informative, optimized dimensions and an explicit loading/failure fallback.
- Form fields need persistent labels, clear constraints, inline errors and announced recovery guidance. Do not use placeholder text as the only label.
- Confirm high-impact or irreversible operations. Disable duplicate submission while pending, but retain a recoverable state when the response is ambiguous.

## Buyer journey acceptance

For Food and Grocery independently verify:

- Address selection, location permission denial and honest serviceability. Never substitute demo coordinates or infer a deliverable location.
- Mode selection is visible and consistent with catalog/cart context.
- Search handles changing queries, filters, categories and mode changes without stale responses replacing newer results. A real zero-result state differs from API failure.
- Restaurant/menu and grocery/product details expose only sourced price, pack/serving size, availability, dietary data and estimates. Unknown/stale is not false/zero.
- Cart updates respect server stock, quantity caps, item availability, mode/store boundaries and conflict responses.
- Checkout uses the selected valid address and current quote; show item subtotal, fees, taxes, discount conditions and payable total before the final action.
- Payment pending, failure, cancellation, timeout/unknown outcome, success and retry/reconciliation are distinct. Never show success before server confirmation.
- Tracking uses current authoritative order events; stale updates remain visibly stale and can be retried without losing the last confirmed timeline.
- Support, cancellation, return and refund copy reflects actual policy and state.

## Operational UI acceptance

- Partner/kitchen: new-order recognition, store scope, accept/reject, preparation, availability, pause/resume and exception states. Never imply a partner role can perform picker/packer-only transitions.
- Picker/packer: claimed work, scan/quantity accuracy, stock mismatch, substitution approval, quality checks, packing and handoff. Prevent stale request responses and duplicate writes.
- Rider: online/offline and location freshness, offer expiry, pickup/drop-off task, navigation handoff, proof, customer-unavailable, failed delivery and return/re-attempt. Do not expose unsafe raw customer contact details.
- Support/admin/manager: least-privilege scope, clear data freshness, explicit unknown/unavailable states, audit-safe confirmations and minimized customer PII. Avoid rendering an optional endpoint failure as a truthful empty queue.
- Operations screens should surface the next actionable exception and its owner, not maximize KPI/card count. Frequent work must be readable in sunlight and usable one-handed where appropriate.

## Web-specific acceptance

- Responsive at narrow mobile, tablet and desktop widths; no clipped action bars, horizontal scroll for core forms or modal overflow.
- Complete keyboard path, logical focus order, visible focus, focus restoration after dialogs, Escape/cancel behavior and no focus traps outside modal dialogs.
- Semantic landmarks, one meaningful page heading, buttons for actions, links for navigation, associated form labels and live announcements for async status/errors.
- Respect prefers-reduced-motion and browser zoom. Avoid DOM rebuilds that unexpectedly reset focus, scroll, entered values or screen-reader context.
- Handle browser refresh, deep links, back/forward navigation and session expiry without losing critical user intent.

## Native / low-end Android acceptance

- Safe-area and keyboard behavior; Android system back; screen reader labels/order; font scaling without overlap.
- Permission denied/revoked, background/foreground, process recreation and expired session.
- Slow/unstable network and offline queue/retry behavior with idempotent writes.
- Profile realistic long catalogs/feeds and large text/images on a low-memory, low-end Android profile. Virtualize long lists and avoid unnecessary full-screen rerenders.
- Avoid battery-intensive polling and continuous animation. Coalesce refreshes and respect server freshness/retry contracts.

## Localization acceptance

English/Hindi availability must be checked per app and per journey. Bhojpuri, Maithili and Urdu are review targets only where explicitly enabled; never claim they are shipped without a real locale catalog, provider wiring, persistence and tested journey. Regional/safety/policy copy needs qualified human review. Urdu requires RTL and bidirectional-input validation if enabled. Voice input needs permission-denied, no-speech, low-confidence, correction, cancel and network failure states.

## Severity rubric

- **P0 — release/security/financial safety:** unauthorized action or data exposure, false payment/order/refund success, unsafe irreversible action, cross-tenant leakage, or core journey data corruption.
- **P1 — major task blocker:** core buyer or operational journey cannot complete or recover; stale/wrong order, stock, price or availability drives a material action; inaccessible critical path.
- **P2 — significant friction:** confusing recovery, layout breakage on supported viewports, localization truncation or accessibility defect with a viable workaround.
- **P3 — polish:** low-impact visual inconsistency or non-blocking detail.

Severity must be justified by reproducible evidence and user impact, not aesthetic preference.

## Definition of done

A surface-level UI/UX pass is complete only when:

- Current source, instructions, actual consumers, app scripts, API contracts, tests and existing open PR changes have been inspected.
- Scope is limited to the named surface; a single writer owns overlapping files and shared tokens remain approval-gated.
- Every accepted P0/P1 finding is fixed or explicitly blocked with owner and evidence.
- Regression tests cover each fixed behavior, including the most relevant negative and recovery path.
- App-specific typecheck/build and focused tests have executed; repository verification has executed where feasible.
- Browser/device manual matrix includes at least small viewport, keyboard/screen reader where relevant, slow/offline recovery and low-end Android for native apps.
- No new service vertical, fabricated capability, fake metric, unsupported ETA, demo coordinate, new paid dependency or avoidable expensive runtime work was introduced.
- Handoff distinguishes source inspection, automated pass, browser/device pass and outstanding work.

## Required audit report

For each app, create or update one dated report under `docs/audit/`:

| Field | Required content |
| --- | --- |
| Surface and revision | App/role, branch and exact commit |
| User tasks | Top three tasks and failure cost |
| Evidence | Paths, tests, CI and device evidence |
| Findings | Severity, reproduction, impact and affected code |
| Changes | Exact files changed and rationale |
| Tests | Exact command, environment, exit code |
| Manual matrix | Device/browser, OS, viewport and journey |
| Residual risk | Blockers, unknowns, owner and next verification |

Do not create a single "all apps fixed" claim from partial audits. Each surface closes on its own evidence.
