# Rider operational gates — implementation and activation status (19 November 2026)

**Status: Partial implementation. Not production-enabled.** This branch implements the masked-calling adapter and server/client contract behind explicit default-off gates. KYC/eligibility, private KYC evidence, rider compensation policy, persistent attendance and physical Android verification remain blocked on approvals, external setup or test access. Do not describe these as approved, deployed or production-ready.

## Scope

Rider workflows for restaurant food delivery and grocery / quick commerce only:
- KYC and eligibility (#98)
- Private KYC evidence storage (#99)
- Masked rider-to-customer calling
- Earnings and payout/rate-card (#101)
- Shift and attendance
- Android proof, GPS, process-death, battery, accessibility and network verification

No private Swiggy internals are assumed. The competitive reference is limited to public product patterns.

## Implementation status

| Workstream | Current source status | What this branch changes | Activation status |
|---|---|---|---|
| KYC and dispatch eligibility (#98) | Existing `@faltu/modules/rider-onboarding` is a pure lifecycle scaffold. No durable applicant/reviewer evidence workflow or dispatch eligibility model/gate exists. | No guessed requirements or blanket legacy rider lockout added. | **Blocked** by Legal/Operations decisions and a legacy/active-order rollout plan. |
| Private KYC evidence (#99) | Public catalog image boundary is hardened (merged PR #152), but it is not a KYC evidence store. | No identity/document bytes, public-image reuse or unapproved storage provider added. | **Blocked** by private storage/KMS, access, retention/deletion, audit and processor/privacy approvals. |
| Masked customer calling | No current provider call endpoint before this branch. | Adds Exotel Lead Assist allocator, assigned-rider-only endpoints, API client methods, EN/HI rider UI handoff, route/adapter/config tests and contract docs. | **Implemented behind default-off gates; not enabled.** Needs Exotel account feature activation, separate credentials and explicit Privacy/Legal approval. |
| Rider rate card and payout (#101) | Merged PR #212 removed the unapproved flat ₹25 accrual. Weekly batch returns `409 RIDER_RATE_CARD_NOT_CONFIGURED` before any settlement writes when delivered rider assignments exist and no approved rate card is configured. | No rate or earnings promise invented and no historical settlement rewritten. | **Blocked** by Finance/Operations approved versioned rate card, effective dates, immutable calculation inputs and reconciliation. |
| Shifts and attendance | Policy-neutral offset timestamp/window and single-session helpers exist in `apps/delivery-app/src/shift-attendance.ts`; no persistent roster, attendance API or rider attendance UI exists. | No geo-radius, grace, working-hours, penalty or payroll rules invented. | **Blocked** by Operations/Legal policy and privacy/dispute model. |
| Android and field reliability | Existing Maestro journeys and GPS/photo/COD code paths exist, but physical proof/GPS/network/battery/accessibility evidence is incomplete. | No false physical-device pass claimed. Adds a guarded masked-call capability/readiness route and mobile handling. | **Blocked** by Android device/ADB/Maestro execution and runner-backed CI. |

## Masked calling: implementation details and safety boundary

### Server contract

- `GET /dispatch/contact-capability` is rider-only and reports only whether a fully configured session creator is available. It is `private, no-store`.
- `POST /dispatch/orders/:orderId/contact-session` is rider-only. The server verifies the rider is the current assignment owner and the order is in `ASSIGNED`, `PICKED_UP` or `IN_TRANSIT`.
- `FAILED_DELIVERY` and `RE_ATTEMPT` are excluded from masked-contact eligibility until Operations and Privacy explicitly approve post-failure contact. The eligibility helper is rechecked before returning a cached number, before allocation and after allocation. A unit test covers permitted and denied states; it has not run on a CI runner.
- Neither phone number is accepted from the client. The server loads the rider and buyer numbers from the database and requires valid, distinct Indian mobile numbers.
- The adapter requests a one-way Exotel Lead Assist allocation: the rider initiates; the customer does not get a reverse dial capability through this allocation.
- The client receives only the provider's virtual number and expiry. Neither real number is returned to the app, logged or stored in Redis.
- Redis caches only the provider allocation ID, virtual number and expiry, uses a 20-second compare-and-delete lock, and limits new allocations to three per rider per minute. Re-reading an existing valid session does not consume another provider allocation.
- The backend revokes provider allocations on delivery completion/return and before a fresh rider-assignment notification; it rechecks assignment again after allocation to close an in-flight reassignment race. If the provider revocation request fails, it records metadata-only warning and relies on the provider TTL as a fallback.
- Exotel is instructed to auto-expire the virtual number at the configured duration. No indefinite relay is created.
- Provider errors are sanitized. If the provider or configuration is unavailable, the route fails closed (503); there is no raw-phone or WhatsApp fallback.
- The dialer is opened with the virtual number. The rider still chooses whether to place the call in the operating system.

### Default-off activation gates

The following remain defaults in `.env.example`:
- `RIDER_MASKED_CALL_ENABLED=0`
- `RIDER_MASKED_CALL_PRIVACY_APPROVED=0`

When enabling is attempted, monolith environment validation requires:
- explicit `RIDER_MASKED_CALL_PRIVACY_APPROVED=1`;
- Exotel Lead Assist tenant ID, account SID and provider token;
- an Operations-approved duration from 300 seconds to 14,688,000 seconds.

**Do not set these flags or add credentials until** Exotel confirms Lead Assist/GreenVN is enabled for the Faltu account, the provider DPA/processor terms and data handling are reviewed, the purpose/notice/retention and access policy are approved, and the call-cost owner/limits are accepted. This branch does not call Exotel in the absence of all gates.

## Provider contract verification — 19 November 2026

The Exotel GreenVN adapter was checked against Exotel's current public API reference:

- [GreenVN overview](https://developer.exotel.com/docs/lead-assist-greenvn/overview): account-level Lead Assist enablement is required, and GreenVN uses a separate Account SID + ExoBridge token rather than the ordinary Exotel API credentials.
- [Manage GreenVN allocations](https://developer.exotel.com/docs/lead-assist-greenvn/api-reference/manage-allocations): the allocation endpoint is `POST /v1/tenants/{tenant_id}/greenvn`; it requires a unique `connection_id`, E.164 `aparty_numbers` and `bparty_numbers`, and `usage`. In `oneway` mode only the A-party can initiate a call to the B-party. Exotel supports `deallocation_policy.duration` and a `DELETE` allocation endpoint; successful deletion returns state `vault`.

The branch maps the rider to A-party and the customer to B-party, uses `oneway`, requests a provider TTL, and deletes the allocation on delivery end/reassignment. Exotel's reference contains both `greenvn` (allocation example) and `green_vn` (response-field table and DELETE/GET examples) spellings for the returned virtual number. The adapter now accepts both spellings and validates the number before returning it. This is a source-contract check only: no Exotel sandbox request, Faltu account enablement or real call was performed.

**TTL warning:** Exotel documents provider durations from five minutes to 170 days. Because Faltu relies on TTL if explicit deletion fails, do not choose a long default or treat the provider maximum as an operational recommendation. Operations must approve the shortest duration that covers the delivery contact window and fallback/retry needs; verify allocation and deallocation behavior in the account-specific sandbox before activation. Provider pricing, call charges and any allocation fees must be confirmed in Faltu's own commercial agreement; do not infer them from the API schema.

## KYC and eligibility (#98/#99): decisions required before build-out

Do not collect Aadhaar, PAN, bank, vehicle, photograph, face/liveness or other identity data by guess. Before adding persistence or document upload, Product/Operations and Legal must publish one signed policy with:
1. The purpose and minimum data categories for each approved rider/vehicle type.
2. Legal basis/notice, data subject contact and correction process.
3. Reviewer roles, separation of duties, evidence required for each decision, reason codes and audit ownership.
4. Retention and deletion schedule, legal holds, access history and breach-response route.
5. Private storage provider, region, key ownership/rotation, envelope encryption, signed upload/download flow, malware/content validation and backup deletion.
6. Existing rider inventory and explicit reconciliation/communication; active assigned deliveries must remain finishable during staged migration.
7. A server-enforced eligibility definition for availability, offers, acceptance and reassignment, including suspension, expired evidence and restoration.
8. Appeals, needs-correction, rejection, suspension and reinstatement workflow, with no inference of approval from role/OTP/history.

The public catalog image endpoint must never be reused for KYC documents. Keep the lifecycle scaffold separate from delivery sessions; do not make sign-in or existing riders fail merely because a new review field is absent.

### Legal context to validate with counsel

- The Bihar Platform Based Gig Workers (Registration, Social Security and Welfare) Act, 2025 states commencement is by a separate Bihar Gazette notification. The Act's enactment date alone does not establish its operative commencement date. Counsel/Operations must verify the applicable notification and rules before encoding obligations.
- The Digital Personal Data Protection Act and Rules have staged commencement. The November 2025 notification does not make every substantive provision effective immediately. Counsel must confirm which provisions and rules apply at the time of launch; privacy-by-design, minimization, access controls and vendor due diligence remain required product safeguards regardless.
- This document is an engineering release gate, not a legal opinion.

## Payout (#101): exact gate

The current fail-closed `RIDER_RATE_CARD_NOT_CONFIGURED` response is intentional. Finance/Operations must supply:
- a signed, versioned rate-card with jurisdiction/zone, effective-from/to dates, order type and approved compensation dimensions;
- explicit treatment of cancellation, reassignment, partial delivery, wait time, distance, incentives/bonuses and adjustments;
- integer-paisa worked examples for food and grocery, including reversals and COD;
- the policy for existing `READY` and `PAYOUT_CREATED` snapshots, including immutable input snapshots and correction/appeal process;
- settlement reconciliation against delivered order assignments, COD ledger, adjustment ledger, payout batch and bank/provider confirmation;
- separate beneficiary ownership/verification and live payout provider approval.

Do not replace the guard with a new arbitrary amount, feature flag, config default or seed record. Keep PSP transfers disabled under the separate payout-beneficiary release gate.

## Attendance: exact gate

Before persistence or mobile controls are added, Operations/Legal must define roster/shift semantics, timezone/holidays, check-in/out authority, location-accuracy and spoof handling, consent/notice, permitted collection window, grace/late rules, leave/training, correction/dispute roles, data retention, appeals and whether any attendance fields affect incentives/pay. Availability presence is not attendance. Do not convert GPS into proof of hours worked or payroll deductions.

## Android / QA release protocol

No device checks are claimed by this branch. Once a runner/workstation and Android test device are available:
- run the exact current branch's module/mobile builds, Vitest, full `pnpm verify`, guarded Postgres/Redis integration suite, and Maestro `smoke.yaml`, `p0-regression.yaml`, `persistence.yaml` plus a valid offer fixture;
- test Android 16 on a low-end device and the target physical phone: camera permissions denied/revoked, photo capture/upload/retry, upload timeout, process death/relaunch, active-order restore, GPS disabled/stale/revoked, Wi-Fi ↔ mobile handover, reconnect convergence, COD ambiguous response, masked-call capability off/on in Exotel sandbox, TalkBack, Hindi speech/labels, 320/360 dp width, large font, battery/thermal/memory/frame time;
- record device model, OS/build, exact commit SHA, command/log artifact, network conditions and pass/fail for each scenario;
- repeat critical failure/recovery journeys at least three times; no inferred pass from source inspection.

## CI blocker

Exact PR #285 head inspected on 19 November 2026: `2170c1186b37d2924229bde7d58b08bb2b320540`.

- CI run [44456306894](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44456306894): Gate, Integration, Docker and required result failed; Expo SDK job skipped.
- Mobile CI run [44456306941](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44456306941): all returned mobile typecheck/test, Android debug build and Expo export jobs failed.
- Security run [44456306875](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44456306875): dependency review, production dependency audit, container scan/SBOM and secret-history scan failed; CodeQL skipped.
- Representative Gate `135332045733`, Integration `135332045935`, delivery Android build `135332046196`, delivery typecheck/test `135332046045` and production dependency audit `135332046030` returned empty step arrays. No repository command execution is evidenced.

This reproduces issue #54's runner-allocation blocker. It is not evidence of a source/test failure and is not a passing check. Do not weaken required checks. The repository owner must resolve the hosted-runner/account policy, capacity or billing issue, then run the exact current head.

## Release decision

**NO-GO to enable the full set of requested capabilities now.** The only newly implementable feature is the masked-call integration, and it remains disabled pending explicit privacy approval and Exotel account enablement. KYC, private KYC storage, payout rates and attendance cannot be safely activated until the specified policies are signed and implemented. Android verification requires a real device and a functioning test runner.

Keep issues #98, #99, #101, #54 and #71 open until their respective exit evidence is recorded.
