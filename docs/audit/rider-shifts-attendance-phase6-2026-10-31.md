# Phase 6 — Rider shifts and attendance: architecture gate

**Date:** 2026-10-31  
**Status:** Domain-only foundation added; operational policy, persistence and UI are not approved.  
**Scope:** apps/delivery-app (headless rider domain package), dispatch availability integration boundaries, rider mobile surfaces and the existing Swiggy REA evidence.

## Executive decision

Do not equate rider availability with attendance. Faltu's availability is an ephemeral dispatch-presence signal with a heartbeat TTL. Attendance is a durable, auditable work-session record. A planned shift is a roster/scheduling concept. These three concerns must remain separate.

This phase adds pure, UI-agnostic primitives for validating absolute shift windows, checking overlap and applying a single check-in/check-out state transition. It adds no API, database table, attendance location collection, roster UI, dispatch gate, penalty, working-hours limit or payout calculation.

## Verified Faltu state

| Area | Code-verified state | Consequence |
|---|---|---|
| Rider mobile navigation | Four tabs: Home/availability, Offers, Earnings, Profile; delivery and support are pushed overlays. No shift/attendance screen is documented in the current mobile audit. | No current rider attendance UI was found. |
| Availability API | GET /dispatch/availability and POST /dispatch/availability; rider-only; write body is { online: boolean }. | This API records online/offline presence, not a shift or attendance event. |
| Presence storage | Redis/KV record faltu:rider:availability:{riderId} with a 300-second TTL; mobile reasserts availability every 15 seconds. | Process death or network loss eventually expires presence; history is not retained. |
| Dispatch behavior | Explicitly offline riders are excluded from automatic offers. If no availability records exist, the pool passes through for compatibility with demo/legacy seeds. Ops-forced assignment bypasses the automatic availability filter. | A future schedule gate must not silently alter the current compatibility or manual recovery behavior. |
| Persistence | Prisma has Staff for outlet-assigned staff, LeaveSchedule for planned store closure/leave, and DispatchAssignment for jobs. No rider shift, roster, attendance-session or attendance-event model was found. | Store leave and order assignment do not provide rider attendance history. |

Primary code locations: packages/modules/dispatch/src/availability.ts, packages/modules/dispatch/src/routes.ts (/availability), packages/modules/dispatch/src/service.ts (resolveAvailablePool), apps/delivery-mobile/src/useRiderData.ts, apps/delivery-mobile/src/screens.tsx, packages/db/prisma/schema.prisma.

## REA evidence — Swiggy (observed vs unknown)

The repository's delivery-partner audit records the delivery app package's KnowNuggets attendance-camera and geo-map check-in surfaces, shift editing, leave, training and community surfaces as observed in the inspected app artifact.

**Observed:** attendance/check-in, shift-editing and leave-related UI/activity strings are present in the inspected rider-app artifact.

**Inference:** the login hub may bring attendance, roster and training together before the rider starts receiving work.

**Unknown:** required check-in evidence, geofence radius, schedule assignment model, shift duration, grace/rounding rules, pay effects, no-show handling, API contracts, reviewer controls and whether camera/geo evidence is mandatory in each case. No Swiggy backend or proprietary behavior is inferred here.

Reference: docs/research/swiggy-ecosystem/DELIVERY_PARTNER_WORKFLOWS.md.

## Risks and required controls

| Severity | Risk | Required control before production |
|---|---|---|
| P0 | Treating the 5-minute availability TTL as proof of paid working time produces false records and no audit trail. | Separate presence, planned shift and attendance event stores. |
| P1 | Blocking dispatch at a roster boundary can strand an active delivery. | A rider with an active assignment must retain the ability to finish it; shift end must never cancel or drop the assignment. |
| P1 | Client clock changes and delayed offline sync can falsify or distort check-in time. | Server receipt time is authoritative. Store client-reported time separately as untrusted evidence if later approved. |
| P1 | Attendance-derived penalties or payout changes can be unfair or legally consequential. | Do not apply deductions, ranking penalties, offer suppression or payout adjustments from attendance until written Ops/Finance policy and legal review exist. |
| P2 | GPS drift, battery restrictions, permissions and patchy rural connectivity can make geo-only attendance unreliable. | Manual fallback and correction workflow; GPS is evidence, not a silent auto-rejection rule. |
| P2 | Camera/biometric collection adds privacy, retention, security and support costs. | No camera, face match or biometric check by default; approve necessity, processor, notice and retention separately. |

## Domain contract added in this phase

apps/delivery-app/src/shift-attendance.ts provides:

- isValidOffsetInstant: strict RFC 3339 instant validation; timezone-free local wall-clock strings are rejected.
- validateShiftWindow: requires valid instants and endsAt > startsAt.
- compareShiftWindows: checks interval overlap using half-open ranges [start, end), allowing adjacent shifts; invalid input is returned as an error, never as overlaps: false.
- applyAttendanceAction: a pure one-session state transition (NOT_CHECKED_IN → CHECKED_IN → CHECKED_OUT); duplicate check-ins, checkout-before-checkin and reopening a closed session are rejected.

The helper deliberately does not decide how a recurring local roster is converted to UTC. The roster service must retain an explicit IANA time zone and define daylight-saving/ambiguous-time behavior before generating shift occurrences.

## Operational decisions required before persistence or UI

1. **Engagement model:** scheduled/assigned shifts, rider-selected slots, open online access, or a mixed model. Do not assume fixed shifts.
2. **Assignment rules:** who creates and publishes rosters, notice window, rider confirmation/cancellation, swaps, waitlists and overbooking behavior.
3. **Work-time policy:** break treatment, maximum continuous time, rest interval, overtime, early/late arrivals, rounding, grace and overnight boundaries. Obtain legal review for the actual worker model and operating state.
4. **Check-in evidence:** server timestamp, optional location precision, whether a store/zone anchor is required, GPS failure/manual fallback and notice/consent. No camera/biometrics by default.
5. **Corrections and disputes:** rider-visible history, correction request, reviewer roles/MFA, reason codes, immutable before/after audit, service-level target and appeal/escalation route.
6. **Offline semantics:** show Pending sync locally; do not display an unconfirmed event as accepted attendance. Keep device event time separate from server received time and send ambiguous records to review.
7. **Commercial effects:** explicit rider contract/terms for incentives, attendance bonuses, guaranteed slots, cancellations and any earnings effect. Keep attendance separate from order-based payout ledgers.
8. **Retention/access:** minimum data, role-scoped access, read audit, deletion/retention schedule and support workflow.

## Recommended rollout

- **Stage A — this PR:** pure domain primitives and architecture gate only.
- **Stage B — policy sign-off:** Ops, Finance and Legal decide the questions above and approve the rider-facing terms.
- **Stage C — persistence:** append-only attendance events plus a derived session view; unique idempotency key per rider/action/session; server-authored timestamps; correction events never overwrite original events; tenant-scoped reviewer access and audit.
- **Stage D — APIs and mobile UI:** rider sees upcoming shift (if rostered), check-in/check-out state, sync status, history and correction action. Ops sees roster coverage, missing punches and review queue. Include Hindi and later native-reviewed Bhojpuri.
- **Stage E — gradual dispatch integration:** only after a roster policy is approved, run in shadow mode, compare results, notify riders and support active deliveries. Roll back without losing attendance evidence.

## Explicit non-goals / release gates

- No automatic shift duration, weekly schedule, attendance grace period, geofence radius or absence classification.
- No selfie, camera, liveness, face recognition or biometric processing.
- No attendance-based deduction, incentive, offer ranking or payout adjustment.
- No dispatch eligibility gate and no forced offline at scheduled end.
- No hard-block of a rider who is already assigned to an order.
- No client-trusted timestamps or silent offline replay.
- No attendance API, Prisma migration or production screen until the Operational Decisions section is approved.

## Verification plan

Run from the repository root:

    pnpm --filter @faltu/delivery-app test
    pnpm --filter @faltu/delivery-app build

The new unit tests cover RFC 3339 validation, invalid dates, shift-end ordering, overlapping and adjacent windows, fail-closed invalid input, check-in/check-out order, duplicate actions and closed-session behavior. These commands must run in CI or a local checkout before the PR is considered verified.
