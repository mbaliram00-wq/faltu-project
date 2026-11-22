# Faltu rider delivery app UI/UX audit — 9 November 2026

## Scope and source of truth

Reviewed the current rider implementation on `fix/rider-uiux-localization-20261109` against the repository's delivery app conventions and the existing rider operational-readiness work.

- `apps/delivery-mobile` is the Expo / React Native rider UI.
- `apps/delivery-app` is the shared, UI-agnostic rider domain and presentation-label package.
- The rider workflow covers phone OTP sign-in, online availability, incoming offers, active food/grocery delivery, pickup handover, delivery proof, COD, earnings, notification inbox, profile and support.

This audit does not treat the mobile app as a buyer app, does not add unrelated commerce surfaces, and does not infer private Swiggy internals.

## Fixes implemented on this branch

1. **Hindi error recovery now follows the selected locale.** Rider action failures use the current locale from the hook, including availability, GPS, offers, delivery transitions and background-location permission errors. The canonical `errorCopy` helper now chooses the reviewed Hindi map for known codes. Unknown server messages are not rendered directly; the UI uses safe generic copy instead. Added missing Hindi COD recovery messages.
2. **Rider status labels use the existing shared localization layer.** Exported `rider-labels` from the delivery package and wired its existing helpers into the mobile screens for location freshness, dispatch availability, sync state, order status, offer lifecycle/countdown, delivery timeline, COD status, failed-delivery reasons and primary/secondary actions.
3. **Photo-proof UI wording and failure feedback are accurate.** The upload button now says “Upload photo” instead of “Capture photo”; photo-ready, capture-permission, capture-failure, upload-failure and upload accessibility text use the selected locale. Native exception text is not exposed as rider-facing copy.
4. **Accessibility and shared controls use localized strings.** Existing English/Hindi keys now drive the rider control hints, inbox announcements, retry hint, screen-header Back label and profile loading announcement.
5. **Order, time and earnings labels are localized.** Order identifiers, ETA/minute labels, next-action copy, earnings row labels and history statuses use dictionary entries. Delivery history dates use a numeric day/month format rather than English month abbreviations.
6. **Regression coverage added or extended.** Error-copy tests cover locale selection and unknown-message privacy; i18n tests cover new EN/HI keys; existing rider-label tests exercise supported workflow states for both locales. The duplicated pickup-handover test suite was removed while retaining one complete pickup regression suite.

## Existing product behavior verified

- The main rider shell is organized around Home, Offers, Earnings and Profile, with delivery / proof / support flows presented as contextual screens or overlays.
- Availability is server-confirmed and gated on usable GPS; online is not merely a client-side toggle.
- Offers carry an expiry countdown and prevent acceptance after expiry.
- Delivery completion uses the verified OTP/photo proof path; the generic rider transition path does not allow an unverified terminal delivery.
- COD collection is server-ledger and idempotency-backed; the client exposes partial/full amount capture and a failure/reconciliation path.
- Navigation opens an external maps app using available store/customer address or coordinates. It is not in-app turn-by-turn navigation.
- Customer calling is not implemented: the contact-customer control is disabled with a clear explanation. No raw customer phone fallback was introduced.
- Hindi and English are the supported rider languages. Bhojpuri remains unavailable pending native-speaker review.

## Open risks and release blockers

### P0 — rider eligibility and sensitive evidence

- **Rider approval is not yet a durable server-side dispatch eligibility gate.** The current role-based rider authorization is not equivalent to a reviewed worker identity/vehicle eligibility lifecycle. Resolve issue [#98](https://github.com/mbaliram00-wq/faltu-project/issues/98) with Operations/Legal policy, persisted reviewer decisions, existing-rider reconciliation, active-assignment handling and enforcement at every dispatch entry point. Do not infer approval from the rider role or existing deliveries.
- **There is no approved private KYC evidence boundary.** Resolve [#99](https://github.com/mbaliram00-wq/faltu-project/issues/99) before collecting identity, vehicle or bank documents. Do not use the public image endpoint; define private object storage, applicant/reviewer authorization, retention, encryption and audit first.

### P1 — money, contact and operational controls

- **The active rider accrual calculation still contains an unapproved flat ₹25-per-drop placeholder.** Finance and Operations must approve a versioned rate card and effective date before launch/payout. Track [#101](https://github.com/mbaliram00-wq/faltu-project/issues/101); do not disguise the placeholder as an approved rate or silently rewrite historical settlements.
- **Masked customer contact is unavailable.** Keep the control disabled until a provider-backed relay has assigned-rider authorization, rate limits, number privacy, expiry, audit and failure handling.
- **Shift attendance is not implemented.** Online/offline availability is a dispatch presence signal, not a shift, check-in, leave or attendance record. Agree the operating policy and build a separate audited lifecycle before relying on attendance data.
- **Cross-role delivery E2E remains a release gate.** Verify food and grocery flows across buyer, restaurant/dark-store, picker/packer, dispatch and rider, including expiry, reassignment, cancellation, COD, failed delivery and return.

### P2 — device and field verification

- Photo capture/upload still needs physical Android verification for camera permission denial, process death, timeout, retry, restart and order-bound evidence access.
- GPS, reconnect, battery, thermal, memory and frame-time behavior still needs measurement on low-end Android devices and real Bihar network conditions.
- TalkBack, text scaling, contrast and Hindi accessibility announcements need a device test pass.
- External maps are currently the navigation handoff. In-app turn-by-turn navigation would require a separate routing/provider decision, failure/offline behavior and field validation; this branch does not add a fake navigation screen.
- Bhojpuri copy must remain disabled until reviewed by native speakers.

## Feature flags and safety constraints

This branch does not turn on `pickup_handover_verification` or `photo_delivery_proof`, change payout transfer settings, add raw-phone contact, or introduce KYC document collection. Keep both pickup handover and photo-proof rollout flags off until the backend, partner/picker surfaces, rider device journeys and operations rollback process are verified. COD/high-value OTP requirements must remain server-enforced.

## Verification status

- GitHub repository access and the exact source files were inspected before editing.
- Branch comparison was clean at the time of audit: based on `master`, with no commits behind it.
- Focused regression tests were added/extended, and the existing shared rider-label test suite was reused.
- **Automated verification is blocked before execution.** PR #179's CI runs [#1384](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42618600617), [#1385](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42618782347) and exact source/test-head run [#1388](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42619035787) all finished with the gate, Docker, integration and required aggregate jobs failed; the Expo Android job was skipped. On run #1388, the gate job's step endpoint returned an empty array (and #1384 log retrieval returned `BlobNotFound`), so no project command output is available. This matches the recurring no-runner/no-steps pattern tracked in [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54). Treat the CI state as **unverified infrastructure failure**, not as a passing gate or a source-level test failure. The GitHub connector cannot inspect Actions billing/policy or hosted-runner settings.
- **Local pnpm/Vitest/TypeScript/Expo/ADB execution was not available through this GitHub connector.** Do not treat source edits or test files as proof that the checks passed. Re-run the full gate after the runner-allocation issue is resolved, then complete the Android/TalkBack/field checks above before rollout.

## Tracking

This work contributes to [#71 — rider operational readiness](https://github.com/mbaliram00-wq/faltu-project/issues/71). It does not close the outstanding policy, privacy, payout, field-test or operational phases.


## 2026-11-19 current-source correction — rider payout and operational readiness

The 2026-11-09 statement that the active rider accrual still contains an unapproved flat ₹25/drop is now historical and is superseded by merged PR #212. Current `packages/modules/payout-settlement/src/service.ts` blocks the selected weekly batch with `409 RIDER_RATE_CARD_NOT_CONFIGURED` before rider or partner settlement writes when delivered rider assignments exist. This is a safety guard, not an approved rate card; Finance/Operations effective dates, immutable historical calculation inputs and reconciliation remain open under issue #101.

Other source changes since this 2026-11-09 snapshot include private-image boundary hardening (merged #152), food/grocery failed-delivery return journeys J10/J11 (merged #182), and policy-neutral shift-attendance primitives. These do not close the private KYC storage/eligibility, masked contact, approved earnings, physical Android or full rollout gates. See [the 2026-11-19 readiness reconciliation](rider-operational-readiness-2026-11-19.md).
