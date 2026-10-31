# Rider KYC and onboarding — Phase 5 policy and architecture gate

**Audit date:** 2026-10-31  
**Scope:** Food and grocery delivery riders  
**Status:** Discovery completed; domain lifecycle scaffold added; production KYC is blocked on policy, privacy, storage, reviewer and migration decisions.

> This document distinguishes verified repository behavior from recommendations and decisions that still require legal/operations approval. It is not legal advice and does not declare which identity documents Indian riders must provide.

## 1. Executive finding

Faltu does not yet have a production rider KYC/onboarding flow. The planned `apps/rider-onboarding-app` is absent from the current `apps/` workspace. There is no `Rider`, `RiderApplication`, `RiderDocument` or rider-KYC approval model in the Prisma schema.

The current backend authenticates an already-provisioned `User(role='rider')`. The rider availability routes and offer-accept route check the authenticated role, not a KYC approval record. The offer service still performs the important existing checks (offer belongs to rider, offer is open and unexpired, compare-and-set claim, unique assignment); it does not perform KYC eligibility checks.

A new unknown phone cannot create a rider account through the generic OTP flow: it is allowed to create a buyer only. Existing/provisioned rider users can sign in, and the current dispatch routes do not consult KYC. This distinction is important: OTP proves control of a phone number, not identity, driver eligibility or permission to work.

**Do not turn on a fail-closed dispatch gate until a migration and safe backfill/review plan exists.** Existing rider accounts have no KYC status to query. Adding a naive `approved === true` check now would make every existing rider ineligible and could interrupt active delivery operations.

## 2. Verified repository facts

| Area | Verified source behavior | Consequence |
|---|---|---|
| App workspace | The current `apps/` directory contains `delivery-app` and `delivery-mobile`, but no `rider-onboarding-app`. | Onboarding screens described in plans are not live. |
| User data | `packages/db/prisma/schema.prisma`: `User` has one string `role`, phone and `deletedAt`; `Staff` is store-scoped. There is no rider application or KYC document model. | No approval status exists to enforce or audit. |
| OTP | `apps/backend/monolith/src/server.ts`, `POST /auth/otp/verify`: a new unknown phone is created as buyer only when the accepted role is buyer; an unknown phone requesting rider gets `ROLE_MISMATCH`. Existing matching rider users can sign in. | Do not treat OTP as rider provisioning or KYC. |
| Availability | `packages/modules/dispatch/src/routes.ts`, `GET/POST /availability`: checks `user.role === 'rider'`, then reads/writes availability. | An existing rider-role account can set availability without a KYC status check. |
| Offer acceptance | `packages/modules/dispatch/src/routes.ts`, `POST /offers/:orderId/accept`: checks rider role, then calls `acceptOffer`. `packages/modules/dispatch/src/service.ts` checks offer ownership/state/expiry and uses a compare-and-set claim plus unique assignment. | Strong offer-integrity checks exist, but there is no KYC eligibility check. |
| Image storage | `packages/modules/images/src/routes.ts`: `POST /upload` is for admin/ops; `GET /:id` serves uploaded image bytes without authentication and sets public caching. `packages/modules/images/src/index.ts` stores image metadata and bytes through the configured storage adapter. | This image pipeline is unsuitable for identity documents. Do not upload IDs/selfies through it or expose them through public image URLs. |
| Compliance module | `packages/modules/compliance` currently covers state/quarter welfare accrual and filing routes. | Gig-worker welfare compliance is a separate concern from rider identity verification. |
| AuthZ / provisioning | `docs/STAFF_PROVISIONING_GAP_ANALYSIS.md` records missing rider approval/invitation provisioning; current code confirms no KYC model or dispatch gate. | Approval and role provisioning must be designed together. |
| Planned documents | `docs/SCREEN_ARCHITECTURE.md` and `docs/GIG_WORKER_COMPLIANCE.md` are marked Planned. The planned Aadhaar/DigiLocker route is not a verified legal requirement or implemented workflow. | Do not copy planned document checklists into production UI. |

## 3. Severity-ranked findings

### P0 — Dispatch does not enforce KYC approval

**Evidence:** `POST /dispatch/availability` (and GET) only checks the rider role; `POST /dispatch/offers/:orderId/accept` checks the rider role before calling the assignment service. No rider KYC record is read.

**Impact:** A provisioned rider-role account can go online and accept offers without a persisted identity/vehicle review result.

**Fix:** Add a shared server-side eligibility policy and enforce it at all entry points that can create dispatch eligibility: availability, offer generation/candidate selection, offer acceptance, direct assignment and any alternate assignment path. The policy needs an approved data model, migration, backfill rules and tests first. Client-only hiding is not an authorization control.

### P0 — Existing public image route must not carry identity documents

**Evidence:** The current generic image GET route is public and caches image bytes publicly.

**Impact:** Government IDs, driving licence, registration certificate, bank evidence or face images could become publicly retrievable if uploaded through the existing image route.

**Fix:** Use a separate private object-storage boundary with authenticated, order/application-scoped or reviewer-scoped reads. Never put KYC objects behind public `/images/:id` URLs.

### P1 — No applicant identity/provisioning model

**Evidence:** `User.role` is a single role string and phone is unique. Unknown rider-role OTP requests are rejected; only buyer creation is public. There is no RiderApplication or invitation model.

**Impact:** A buyer who also wants to become a rider cannot be safely supported by simply creating a second user for the same phone. Granting `role='rider'` before review would grant access to rider endpoints that currently lack approval checks.

**Fix:** Design an applicant/session identity that is distinct from an active rider identity, or explicitly approve a multi-role identity model. Approval must atomically provision/activate the rider identity and record the reviewer decision.

### P1 — No approved evidence matrix or retention policy

**Evidence:** The existing screen architecture and gig-worker compliance documents are design plans; there is no implemented rider checklist or document retention service.

**Impact:** Faltu cannot show a justified document list, retention notice, deletion schedule or lawful review purpose.

**Fix:** Legal and operations must sign off the per-vehicle, per-location evidence matrix, optional alternatives, purpose, privacy notice, consent or other lawful basis, retention/deletion periods, grievance/appeal path and data processors before document collection.

### P1 — Reviewer authorization and audit requirements are unresolved

**Evidence:** Existing auth readiness documentation records missing privileged step-up/MFA as a release blocker. No rider KYC reviewer roles, dual-control rules or append-only review history exist.

**Impact:** Identity evidence could be viewed or approved by an over-broad admin/support role without adequate accountability.

**Fix:** Define least-privilege reviewer roles, step-up authentication, separation between submitter and approver where required, reason codes, immutable audit events and monitored evidence access before enabling review.

## 4. Decisions required before document collection

No document type should be hard-coded until the following are approved.

| Decision | Required owner | Minimum decision output |
|---|---|---|
| Rider categories and jurisdiction | Legal + Operations | Where Faltu operates and which actual rider/vehicle types are supported (e.g. bicycle, motor vehicle, walking/other where applicable). |
| Identity evidence | Legal | Whether evidence is required, the precise accepted document(s), alternatives and a non-document path where lawful. Do not assume Aadhaar is mandatory. |
| Driving/vehicle evidence | Legal + Fleet/Ops | What is required for each supported vehicle class and which expiry/validity rules apply. |
| DigiLocker / verification provider | Legal + Security | Approved provider, contract/DPA, API scopes, user consent flow, security review, verification response retained and vendor deletion terms. |
| Bank/payee verification | Finance + Legal + Security | Separate purpose, provider, ownership verification method, permitted fields and payout-system boundary. Do not collect bank documents merely because they are convenient. |
| Face/liveness/background checks | Legal + Security + Operations | Necessity, proportionality, vendor, explicit notice/consent where required, data minimization, retention and manual fallback. These are not enabled by default. |
| Privacy and rights | Privacy/Legal | Notice, purpose, lawful basis, access/correction/deletion and grievance/appeal handling, retention and legal-hold rules. |
| Reviewer model | Security + Operations | Roles, MFA/step-up, reviewer scope, segregation of duties, reason codes, appeal/re-review and audit visibility. |
| Existing rider migration | Operations + Engineering | Inventory of current rider IDs, evidence status, grandfathering criteria if any, review SLA, communication, kill switch and rollback plan. No automatic approval by default. |
| Applicant identity model | Identity/Backend | How a person with an existing buyer account applies without duplicating a unique phone identity or gaining rider permissions early. |

## 5. Recommended target architecture (not yet wired)

1. **Separate onboarding client.** Keep document capture, application status and training in a dedicated `rider-onboarding-app`; keep the mission-critical delivery app lean.
2. **Separate applicant lifecycle from active rider authorization.** Phone verification creates only an applicant session/application, not a dispatch-capable rider role. Approval must not be inferred from OTP success.
3. **Policy-versioned requirements.** Store the policy version used for each submission and review. A later checklist change must not silently rewrite an existing application.
4. **Private document service.** Use private object storage, TLS, server-side MIME/signature and size checks, checksum, malware scanning, encryption at rest with managed keys, opaque object keys and short-lived signed upload/download URLs. Do not store document bytes in PostgreSQL, Redis, logs, analytics or public image storage.
5. **Minimal metadata.** Persist only evidence category, opaque object key, checksum, byte size, media type, upload/review timestamps, policy version and status. Avoid raw full ID numbers; retain masked/tokenized references only where explicitly approved.
6. **Reviewer isolation.** Authenticated, least-privilege reviewers; step-up/MFA; audit every view/download/decision; never include the image or full identifier in logs. A rejection must carry an approved reason code and appeal route.
7. **Append-only review events.** Record application ID, from/to status, reviewer actor ID, policy version, reason code and timestamps. No document contents or full IDs in audit events.
8. **Shared dispatch eligibility policy.** Once model/backfill are ready, require server approval and all current required checks at every dispatch path. Expired, suspended, missing or unknown states fail closed for new offers; define how active assignments are safely handled.
9. **Human review first.** Do not add AI face matching, automated rejection or biometric/liveness capture without separate necessity, vendor and privacy approval. Provide a human review path.
10. **Low-bandwidth capture UX.** Only after policy approval: resumable uploads, local preview, explicit permission requests, clear upload progress, retry after network loss, no duplicate submission, accessible Hindi/English copy and no long-lived document cache on shared devices.

## 6. Domain lifecycle scaffold added in this increment

Added `@faltu/modules/rider-onboarding` with a pure, policy-neutral state machine and tests.

States: `DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `NEEDS_CORRECTION`, `APPROVED`, `REJECTED`, `SUSPENDED`.

Allowed transitions are explicit and unknown transitions fail closed. Suspended applications must return to review; there is no direct `SUSPENDED → APPROVED` transition. Rejected applications are terminal in this scaffold pending an approved appeal/reapplication rule.

**The package does not contain PII, document types, storage, APIs, UI, persistence or dispatch wiring.** It is not a KYC implementation and must not be used as a dispatch gate without the reviewed schema, policy, migration, audit and integration work.

## 7. Implementation gates and release criteria

### Gate A — Policy and privacy (blocking)
- Legal/Operations approve evidence matrix and vehicle categories.
- Privacy notice, consent/lawful basis, data processor terms, retention/deletion and grievance/appeal are signed off.
- Provider/security review is complete for any digital identity, bank verification, face/liveness or background check.

### Gate B — Identity, data and storage (blocking)
- Applicant identity approach resolves single-role/unique-phone constraint.
- Schema and migration reviewed, including legacy rider backfill.
- Private object storage and key management provisioned; public image store explicitly excluded.
- Upload/read/delete ACL, malware scanning, retention jobs, audit logs and backup lifecycle tested.

### Gate C — Reviewer workflow (blocking)
- Least-privilege reviewer roles and step-up/MFA exist.
- Correction, reject, appeal and suspend/re-review states are documented.
- Evidence access and decisions are audit-trailed.

### Gate D — Eligibility integration (blocking)
- Server checks cover availability, offer generation, offer acceptance, direct assignment and alternate paths.
- Pending, unknown, rejected, suspended and expired evidence cases are tested.
- Existing riders are migrated according to an approved backfill policy; no mass lockout.
- Active assignments and appeals have safe handling; client UI is not relied on for enforcement.

### Gate E — Field readiness
- Android camera/storage permission, low-bandwidth retry, upload resume, accessibility, Hindi review and supported device testing pass.
- Reviewer SLA, appeal handling, deletion request and incident runbooks are exercised.
- Monitoring covers upload failures, reviewer backlog, access anomalies, and eligibility denials without logging PII.

## 8. Explicit non-goals for this PR

- No Aadhaar, PAN, driving licence, RC, insurance or bank-document collection.
- No selfie, face match, liveness or background-check vendor.
- No public or signed URL for any identity document.
- No KYC Prisma migration, because the required data fields, processors, retention, reviewer role and existing-rider migration are not approved.
- No production dispatch gate, because there is no reliable existing rider approval state to read or backfill.
- No automatic approval or blanket blocking of current riders.

**Next safe action:** obtain the Gate A policy decisions, then design the applicant identity, schema and private document boundary together. Do not start document upload UI before those decisions are approved.
