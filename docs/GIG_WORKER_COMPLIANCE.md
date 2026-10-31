# Gig Worker Compliance — Regulatory Framework

**Last Updated:** 2026-10-31
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).

> **Legal verification gate:** This is a planning document, not a legal opinion or an approved rider KYC checklist. Validate every statute, deadline, contribution rule, worker-data field and portal integration against current official primary sources and counsel before implementation. Do not use this planning document as a private Faltu KYC checklist. Central worker registration under Social Security Code section 113 / Central Rules Rule 48 has its own Aadhaar and self-declaration requirements on the designated government portal; that does not by itself authorize Faltu to collect or retain raw Aadhaar copies for a separate private KYC purpose. Rider identity/vehicle review remains separate from worker welfare registration and contribution tracking.


> India's gig worker regulatory landscape in 2026 is a multi-layered patchwork of central and state laws. This document defines Faltu's compliance architecture — registration, welfare contributions, grievance redressal, and reporting.

---

## Regulatory Landscape (verified 2026-10-31)

### Central: Code on Social Security, 2020 + Social Security (Central) Rules, 2026

**Verified commencement:** Sections 17–141 of the Code, including section 113 (gig/platform worker registration) and section 114 (social-security schemes/contributions), were brought into force from 21 November 2025 by S.O. 5319(E). The Social Security (Central) Rules, 2026 (G.S.R. 344(E)) were notified on 8 May 2026 and their Rule 1(2) says they came into force on publication.

**Important portal distinction:** The Rule 48 worker-registration route is the designated Central Government portal; the Ministry's existing e-Shram portal has an Aggregator module. Shram Suvidha is a separate establishment-registration portal under Rule 5. Do not label e-Shram worker registration as Shram Suvidha registration.

| Requirement | Verified rule | Engineering implication |
|-------------|---------------|-------------------------|
| Worker portal registration | Code section 113 + Rule 48(2)(a): gig/platform workers aged 16+ register with Aadhaar and other documents prescribed by the Central Government, on a self-declaration basis, on the designated Central Government portal. | Treat as a government worker-registration workflow. This does **not** automatically authorize Faltu to collect/store raw Aadhaar or document copies for private KYC. |
| Existing platform workers | Rule 48(2)(b): aggregator shares engaged worker details through API or other electronic mode within 45 days of commencement of these Rules for UAN/unique-number generation/linking. | Rules commenced 8 May 2026; 45-day deadline fell on 22 June 2026. Confirm Faltu's own aggregator onboarding/submission status urgently. |
| New worker join | Rule 48(2)(c): aggregator registers new gig/platform workers on the designated portal in real time or daily. | Need an approved e-Shram aggregator integration or a government-approved assisted/manual fallback. Do not invent API routes. |
| Worker exit | Rule 48(2)(c): share worker exit details in real time or daily. | Add an idempotent, auditable exit-sync workflow; exit from Faltu dispatch and portal reporting are distinct events. |
| Worker-data updates | Rule 48(2)(g): aggregator shares worker particulars monthly or at other periodicity/form specified on the designated portal. | Retain only required fields; implement reconciliation and correction queue after portal contract/spec is obtained. |
| Social-security benefits threshold | Rule 48(2)(e): for benefit eligibility, a worker generally needs 90 engagement days with one aggregator or 120 days across aggregators in the last financial year, subject to scheme-specific conditions. | This is a benefits threshold, **not** a general rider hiring or dispatch eligibility threshold. |
| UAN / identity card | Rule 48(2)(d): eligible registered workers receive an identity card; digital card is downloadable from the designated portal. | Persist only the minimum portal reference/status required for reconciliation; do not use a UAN as proof of driving licence or identity review. |
| Aggregator portal onboarding | Rule 48(2)(i) and the Ministry's e-Shram Aggregator module. | Confirm aggregator registration, SPOC, API credentials/spec, test/UAT, production access and worker feed status with MoLE. |

The Ministry stated on 29 January 2026 that e-Shram's Aggregator module had been launched on 12 December 2024 and 12 major aggregators had been onboarded at that point. That is evidence the module exists, not evidence that Faltu has access or that a public API contract is available.

**Contribution / reporting — conditional, do not accrue speculatively:** Code section 114(4) sets a band of 1–2% of annual turnover for notified aggregator categories, capped at 5% of the amount paid/payable to gig/platform workers; the Central Government must notify the applicable rate. Section 114(5) separately says the commencement date of aggregator contributions must be notified. I did not verify a notification setting either the operative rate or contribution commencement date as at 31 Oct 2026. Rule 49 provides the assessment/filing machinery (provisional assessment by 30 June, final return/outstanding amount by 31 October after financial-statement finalisation), but those dates must not be treated as a currently payable Faltu levy until the section 114(4)/(5) notifications are verified. Finance/Legal must re-check the latest Gazette before accrual, collection or payment.

**Portal access blocker:** This repository contains no Faltu e-Shram aggregator credentials, API contract, UAT result, worker feed or successful registration receipts. No integration endpoint has been inferred. Until MoLE provides approved access/specifications, use a tracked manual reconciliation process approved by Compliance; do not build a speculative API client.

### Karnataka: Platform-Based Gig Workers Act, 2025

| Requirement | Detail | Status |
|-------------|--------|--------|
| Welfare fee | ₹0.50/2W ride, ₹0.75/3W, ₹1.00/4W | HC refused stay (Jul 3, 2026); fee must be deposited |
| Fee accrual | Auto-accrued per DELIVERED ride (idempotent by orderId) | Implemented — `WelfareAccrual` table, `/compliance/welfare/:state/:quarter` |
| Filing | Quarterly deposit tracked | Implemented — `WelfareFiling` per (state, quarter); admin/support mark deposited |
| Platform registration | Mandatory | Ongoing |
| Grievance redressal | Written reasons for deactivation | Required |
| Language | Kannada + English + worker's language | Required |

### Other State Laws — commencement must be checked per statute

| State | Law | Commencement / status note | Relevance |
|-------|-----|----------------------------|-----------|
| Rajasthan | Rajasthan Platform Based Gig Workers (Registration and Welfare) Act, 2023 | Section 1(3) requires a State Gazette commencement notification; verify the exact notification and rules before activating state-specific obligations. | Separate state compliance gate. |
| Bihar | Bihar Platform Based Gig Workers (Registration, Social Security and Welfare) Act, 2025 (Bihar Act 08 of 2025; published 12 Aug 2025) | Section 1(3) requires a date appointed by notification in the Bihar Gazette (different provisions may have different dates). We have not verified a commencement notification or functioning Board/rules as at 31 Oct 2026. Do not label the Act simply “enforced” or assume a portal/fee is operational. | **High relevance:** Schedule I expressly includes food and grocery delivery. Track commencement, Board constitution, rules, worker/aggregator registration procedure and fee notifications. |
| Jharkhand | Jharkhand Platform Based Gig Workers (Registration and Welfare) Act, 2025 (Jharkhand Act 13 of 2025; Gazette 6 Jan 2026) | Section 1(iii) provides for notification commencement, with a proviso that commencement is deemed no later than the 120th day from the Act date unless an earlier notification applies. Separately verify rules, Board, registration procedure and contribution start date. | Do not enable state-specific reporting/fees from the Act title alone. |
| Karnataka | Karnataka Platform-Based Gig Workers (Social Security and Welfare) Act, 2025 | Distinct commencement and fee notifications apply; verify the current consolidated Act and notifications before adapting rates or implementation. | Separate state implementation. |
| Telangana | Telangana platform/gig-worker legislation | Confirm the enacted instrument, commencement, rules and notifications from the State Gazette before implementation. | Separate state implementation. |

**Bihar primary-source note:** the official Bihar Gazette copy (12 Aug 2025) includes food and grocery delivery in Schedule I and requires a separate commencement notification in section 1(3). The Bihar Government's digital repository lists the Act. A Bihar CM Secretariat response dated 30 Mar 2026 confirms the Act was passed, but does not itself confirm the section 1(3) commencement notification or operational Board procedure.

### Key Legal Conflict

Central and state worker-registration/welfare frameworks can overlap, but commencement dates, registration procedure, fees and non-duplication rules are instrument-specific. Do not simply stack contribution rates or assume every state Act is operational. Check the applicable Gazette commencement and rules, the Central aggregator contribution notification, and the state-specific Board/fee notices before configuring ledgers. Obtain counsel's advice on any repugnancy or double-contribution question.

---

## Compliance Architecture

### Data Model

```typescript
// Central: e-Shram aggregator module sync (worker registration); Shram Suvidha is establishment registration
interface GigWorkerRegistration {
  workerId: string;          // Faltu internal
  encryptedUanReference?: string; // Only if needed for reconciliation; encrypt and restrict access
  // Identity evidence fields remain undefined until legal/privacy policy is approved.
  engagementDays: number;     // Running count for current FY
  totalEarnings: Paisa;       // Current FY earnings from Faltu
  status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED' | 'EXITED';
  lastEngagementDate: Date;
  onboardingDate: Date;
  exitDate?: Date;
  statesOperatingIn: string[]; // Karnataka, Rajasthan, etc.
}

// State-level welfare fee tracking
interface StateWelfareContribution {
  id: string;
  state: 'KARNATAKA' | 'RAJASTHAN' | 'BIHAR' | 'JHARKHAND' | 'TELANGANA';
  quarter: string;            // e.g. "2026-Q2"
  totalRides2W: number;
  totalRides3W: number;
  totalRides4W: number;
  feeAmount2W: Paisa;         // ₹0.50 × rides
  feeAmount3W: Paisa;         // ₹0.75 × rides
  feeAmount4W: Paisa;         // ₹1.00 × rides
  totalFee: Paisa;
  deposited: boolean;
  depositDate?: Date;
  receiptUrl?: string;
}
```

### Service Architecture: Compliance Service (`:3034`)

The Compliance Service is a dedicated service responsible for:
1. Worker registration sync with central portal (API integration)
2. State welfare fee calculation and deposit tracking
3. Quarterly/annual contribution computation
4. Compliance reporting dashboard
5. Regulatory filing automation

**Prerequisites (Phase 1 — build the counters):**
- Add `vehicleType` to rider profile
- Track engagement days per rider (any day with earnings)
- Store daily earnings per rider
- Flag riders operating in regulated states

**Full service (Phase 2 — not Phase 5):**

| Component | Purpose |
|-----------|---------|
| Worker registration module | Real-time API integration with Shram Suvidha portal |
| State welfare fee calculator | Per-ride fee accrual at transaction time |
| Quarterly filing automation | Auto-generate state-wise reports and payment files |
| Contribution ledger | Track central + state contributions separately |
| Compliance dashboard | Admin-app module for ops team |

---

## Compliance Dashboard (admin-app Module)

### Rider Compliance View

| Column | Data | Source |
|--------|------|--------|
| Rider ID | Unique identifier | User service |
| Vehicle type | EV/PETROL/CNG | Rider profile |
| Engagement days (FY) | Running count | Daily earnings check |
| States active in | Current city + past 30 days | Location ingestion |
| Central registration | Synced / Pending | Compliance service |
| State welfare fee | Up to date / Due | Compliance service |
| Compliance status | Green/Yellow/Red | Composite score |

### Platform Compliance View

| Metric | Target | Frequency |
|--------|--------|-----------|
| Central worker registration % | 100% | Daily |
| State welfare fee deposit | On-time, quarterly | Quarterly |
| Contribution payment | By June 30 / Oct 31 | Annual |
| Pending deactivation appeals | 0 > 48h | Real-time |
| Active state licenses | All required | Monthly |

---

## Operational Flows

### Rider Onboarding

```
Rider submits an application (onboarding app — planned, not implemented)
    │
    ├─ Verify phone ownership via OTP (not identity or rider eligibility)
    ├─ Collect identity/vehicle evidence only after the approved policy matrix exists
    ├─ Do not assume Aadhaar, liveness or background checks are required
    ├─ Record the applicable vehicle/location facts only where approved for welfare rules
    │
    ▼
Separate workflows
    ├─ Rider KYC review: policy-approved evidence, reviewer decision and audit trail
    └─ Worker welfare compliance: applicable registration, engagement and contribution records
```

### Daily Engagement Tracking

```
End of day batch (or real-time via event bus)
    │
    ▼
Compliance Service consumer
    ├─ Check: Did rider earn > ₹0 today?
    ├─ Yes → increment engagementDays
    ├─ Calculate per-ride welfare fee by state
    └─ Write to contribution_ledger table
```

### Quarterly Filing

```
Quarter end (Mar 31, Jun 30, Sep 30, Dec 31)
    │
    ▼
Compliance Service
    ├─ Aggregate all state welfare fees for quarter
    ├─ Generate state-wise filing report
    ├─ Initiate payment (via Payment Service or direct NEFT)
    ├─ Upload receipt to compliance_ledger
    └─ Update dashboard: QUARTER_FILED
```

---

## Key Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Central vs state overlap unresolved | Double contribution liability | Build both systems; provision for refund claims |
| 90-day threshold excludes casual riders | Most riders don't qualify for benefits | Track engagement days; communicate threshold to riders |
| Welfare fee passed to riders | Rider dissatisfaction, churn | Faltu absorbs fee as cost of operations |
| Portal API not yet functional (govt) | Cannot comply with registration deadline | Build batch upload fallback; track govt API readiness |
| New states passing gig worker laws | Fragmented compliance burden | Modular state config; add new state = add config entry |

---

## Build Timeline

| Phase | Component | Timeline |
|-------|-----------|----------|
| MVP (Phase 1) | Engagement day tracking in rider profile | Day 1 |
| MVP (Phase 1) | Vehicle type field in rider onboarding | Day 1 |
| Phase 2 | Shram Suvidha portal API integration | 3 months |
| Phase 2 | Welfare fee accrual at transaction time | 3 months |
| Phase 2 | Compliance dashboard (admin-app) | 4 months |
| Phase 2 | Quarterly filing automation | 5 months |
| Scale | Multi-state config expansion | As needed |

---

## References

- Social Security (Central) Rules, 2026 — Gazette Notification, May 8, 2026
- Karnataka Platform-Based Gig Workers Act, 2025 — HC Order Jul 3, 2026
- Rajasthan Platform-Based Gig Workers Act, 2023
- Telangana Platform-Based Gig Workers Bill, 2026
- e-Shram Portal API Specifications (Shram Suvidha)
- MediaNama analysis: Gig Worker 90-day threshold, May 2026
- Forbes India: Gig workers enter social security net, May 2026


## Rider identity policy boundary

Rider identity verification is not the same workflow as statutory worker registration or state welfare-fee accounting. The legal evidence checklist, applicant identity/session model, verification providers, consent/privacy notice, document retention, reviewer roles and dispatch eligibility gate are not approved or implemented.

See [Rider KYC policy and architecture gate](audit/rider-kyc-policy-and-architecture-gate-2026-10-31.md). Do not collect Aadhaar, PAN, driving licence, registration certificate, bank evidence, selfies or biometric/liveness data based solely on this planning document.


## Separation of statutory registration from Faltu rider KYC

1. **Central e-Shram worker registration** is a statutory government workflow under Code on Social Security section 113 and Rule 48. It uses the designated portal, Aadhaar/self-declaration requirements and an aggregator worker feed. Faltu must secure aggregator onboarding/specifications and confirm its current submission status.
2. **Bihar State Board registration** is separate. Bihar Act 08 of 2025 includes food/grocery delivery but section 1(3) requires a separate commencement notification; verify this and the Board/rules before activating state requirements.
3. **Faltu private rider KYC** is a separate fitness/identity/vehicle review. The central e-Shram Aadhaar registration rule must not be treated as blanket permission to collect raw Aadhaar copies or reuse the Aadhaar data for unrelated internal purposes.
4. **Driving/vehicle compliance** applies by actual vehicle use. Section 3 of the Motor Vehicles Act requires an effective driving licence to drive a motor vehicle in a public place. It does not establish that every rider type (for example a bicycle-only courier) must submit a driving licence. Define the evidence matrix by vehicle class with counsel and operations.
5. Never store government identity document bytes in the current public `/images/:id` route. A separate private evidence store and approved purpose/retention policy are mandatory before any private document upload.

### Primary sources reviewed (2026-10-31)

- [Code on Social Security, 2020 commencement notification S.O. 5319(E), 21 Nov 2025](https://labour.gov.in/sites/default/files/e-_noti-ss_0.pdf)
- [Social Security (Central) Rules, 2026, G.S.R. 344(E), Rule 48 and Rule 49, 8 May 2026](https://www.labour.gov.in/static/uploads/2026/05/49aa9b62c2125499c37399b90e969d67.pdf)
- [Ministry of Labour & Employment / PIB: e-Shram Aggregator module, 29 Jan 2026](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2220307)
- [Official Bihar Gazette: Bihar Act 08 of 2025, 12 Aug 2025](https://vidhansabha.bihar.gov.in/pdf/enected%20bill/gudget2025/1339.pdf)
- [Bihar Transport Department citizen charter](https://betastate.bihar.gov.in/transport/citizencharter)
