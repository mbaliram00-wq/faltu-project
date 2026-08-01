# Gig Worker Compliance — Regulatory Framework

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> India's gig worker regulatory landscape in 2026 is a multi-layered patchwork of central and state laws. This document defines WerOne's compliance architecture — registration, welfare contributions, grievance redressal, and reporting.

---

## Regulatory Landscape (July 2026)

### Central: Code on Social Security (Central) Rules, 2026

Notified May 8, 2026. Came into force immediately.

| Requirement | Detail | Deadline |
|-------------|--------|----------|
| Aggregator registration on Shram Suvidha portal | Register as an aggregator | 45 days from notification (Jun 22, 2026) |
| Worker data upload | All currently engaged gig workers | 45 days from notification |
| New worker registration | Real-time or daily | Ongoing |
| Exit reporting | Real-time | Ongoing |
| Quarterly worker data update | Per portal schedule | Ongoing |
| Contribution payment | 1-2% of annual turnover OR 5% of payouts | June 30 (provisional), Oct 31 (final audited) |
| Late payment penalty | 1% per month (12% annual) | Automatic |

**Eligibility threshold:** Worker qualifies for benefits only if engaged ≥90 days with a single aggregator or ≥120 days across multiple aggregators in the previous financial year. Eligibility stops at age 60.

**Definition of "engaged":** Any calendar day where the worker earns any income from the aggregator, regardless of amount.

### Karnataka: Platform-Based Gig Workers Act, 2025

| Requirement | Detail | Status |
|-------------|--------|--------|
| Welfare fee | ₹0.50/2W ride, ₹0.75/3W, ₹1.00/4W | HC refused stay (Jul 3, 2026); fee must be deposited |
| Fee accrual | Auto-accrued per DELIVERED ride (idempotent by orderId) | Implemented — `WelfareAccrual` table, `/compliance/welfare/:state/:quarter` |
| Filing | Quarterly deposit tracked | Implemented — `WelfareFiling` per (state, quarter); admin/support mark deposited |
| Platform registration | Mandatory | Ongoing |
| Grievance redressal | Written reasons for deactivation | Required |
| Language | Kannada + English + worker's language | Required |

### Other State Laws

| State | Law | Status | Key Provisions |
|-------|-----|--------|----------------|
| Rajasthan | Platform-Based Gig Workers Act, 2023 | Enforced | Welfare fund, written contracts, algorithm transparency |
| Bihar | Gig Workers Welfare Law, 2024 | Enforced | Registration, welfare board, social security |
| Jharkhand | Gig Workers Welfare Law, 2025 | Enforced | Registration, grievance redressal, welfare linkage |
| Telangana | Platform-Based Gig Workers Bill, 2026 | Passed | 1% welfare levy, insurance, pensions, maternity support |

### Key Legal Conflict

The central vs state overlap is unresolved. Karnataka HC is hearing a constitutional challenge (IAMAI vs State of Karnataka). The central Code on Social Security, 2020 and state laws both claim jurisdiction. Article 254 (repugnancy) may ultimately decide. **WerOne must comply with both until the conflict is resolved.**

---

## Compliance Architecture

### Data Model

```typescript
// Central: Shram Suvidha portal sync
interface GigWorkerRegistration {
  workerId: string;          // WerOne internal
  shramSuvidhaId?: string;    // Central portal ID (returned after registration)
  aadhaarLinked: boolean;
  engagementDays: number;     // Running count for current FY
  totalEarnings: Paisa;       // Current FY earnings from WerOne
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
Rider signs up (rider-onboarding-app)
    │
    ├─ Collect Aadhaar (DigiLocker), vehicle details
    ├─ Vehicle type → determines welfare fee rate
    ├─ City → determines applicable state laws
    │
    ▼
Compliance Service
    ├─ Register on Shram Suvidha portal (real-time API)
    ├─ Return central registration ID
    ├─ Add to state welfare registry if applicable
    └─ Set compliance status = ACTIVE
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
| Welfare fee passed to riders | Rider dissatisfaction, churn | WerOne absorbs fee as cost of operations |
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
