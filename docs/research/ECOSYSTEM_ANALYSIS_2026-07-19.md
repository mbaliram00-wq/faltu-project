# Ecosystem Analysis — 2026-07-19

**Last Updated:** 2026-07-19

**Scope:** Comprehensive analysis of all 93 markdown docs across 6 directories, covering 11 apps, 25 services, 24 ADRs.
**Method:** Full file scan + grep for inconsistencies, count mismatches, phase numbering, stale references.

---

## 1. Document Inventory

| Category | Count | Details |
|----------|-------|---------|
| ADRs | 24 | 002–038 (gaps: 001, 003–009, 012, 016–020 not present) |
| App docs | 13 | 11 active + 1 archived + 1 TODO |
| Architecture | 9 | ARCHITECTURE, APP_ARCHITECTURE, BACKEND_CANONICAL, API_CONTRACT_MATRIX, ECOSYSTEM_SERVICES, ECOSYSTEM_FUTURE_PROOF, API, API_VERSIONING, ENV |
| Security | 3 | SECURITY, CRASH_REPORTING, CONTENT_MODERATION |
| Ops | 9 | DARK_STORE_OPS, DISPATCH_ENGINE, DISPATCH_SCORING_V2, INVENTORY_SYSTEM, ORDER_STATE_MACHINE, PAYMENT_ARCHITECTURE, SAGA_PATTERNS, SLA_SLO, REALTIME_OPS_DASHBOARD |
| Quality | 6 | TESTING_STRATEGY, LOAD_TESTING, FAILURE_MODES, AB_TESTING, ANALYTICS_INSTRUMENTATION, UI_UX_SYSTEM |
| Infrastructure | 4 | SETUP, RUNBOOK, INCIDENT_MANAGEMENT, DISASTER_RECOVERY |
| Discovery | 3 | SEARCH_ARCHITECTURE, SERVICEABILITY, DYNAMIC_PRICING |
| Delivery | 1 | DELIVERY_MATCHING |
| Research | 3 | RESEARCH_FINDINGS_2026-07-17, RESEARCH_FINDINGS_2026-07-18, LANGUAGE_STRATEGY |
| Meta | 4 | CHANGELOG, CONTEXT, CONTRIBUTING, DECISIONS, README, PRD, ROADMAP |
| Archive | 5 | dark-store-app, ELASTICSEARCH_MIGRATION, SCYLLADB_MIGRATION, SEARCH_ARCHITECTURE_SPLIT, services-legacy-inventory |
| Audit | 1 | AUDIT_REPORT |
| **Total** | **93** | |

---

## 2. Critical Inconsistencies

### 2.1 App Count: 9 vs 11 (8 files wrong)

| File | Line | Says | Should Say |
|------|------|------|------------|
| SETUP.md | 11 | "9 apps" | "11 apps" |
| SETUP.md | 18 | "9 apps" | "11 apps (plus supplier-app and rider-onboarding-app)" |
| SETUP.md | 599 | "9 apps" | "11 apps" |
| CONTRIBUTING.md | 49 | "All 9 apps" | "All 11 apps" |
| CONTRIBUTING.md | 65 | "All 9 apps" | "All 11 apps" |
| UI_UX_SYSTEM.md | 329 | "all 9 apps" | "all 11 apps" |
| AB_TESTING.md | 5 | "all 9 apps" | "all 11 apps" |
| APP_ARCHITECTURE.md | 293 | "all 9 apps" | "all 11 apps" |

### 2.2 dark-store-app Still Referenced in Active Docs (8 files)

| File | Lines | Status |
|------|-------|--------|
| CRASH_REPORTING.md | 102 | Remove entry |
| ANALYTICS_INSTRUMENTATION.md | 311 | Remove entry |
| AB_TESTING.md | 254 | Remove entry |
| API_VERSIONING.md | 158 | Remove entry |
| UI_UX_SYSTEM.md | 226, 381, 462, 479 | Replace refs or add archived note |
| INVENTORY_SYSTEM.md | 75 | Replace ref |
| research/RESEARCH_FINDINGS_2026-07-17.md | 1653, 1732, 1764 | Stale refs to old doc |

### 2.3 ARCHITECTURE.md Diagram Shows Only 5 Apps

Line 14 shows: `buyer-app`, `partner-app`, `picker-packer-app`, `delivery-app`, `admin-app`

Missing: `kitchen-app`, `manager-app`, `support-agent-app`, `supplier-app`, `rider-onboarding-app`, `ad-platform`

This is the most visible diagram in the entire project and it's 55% complete.

### 2.4 "10-Minute Promise" Still Used Despite Government Ban

India government ordered removal of "10-minute delivery" claims from branding/advertising (Jan 2026). ECOSYSTEM_FUTURE_PROOF.md already flags this ("No '10-min' guarantee text in UI"), but 5 other docs still use it:

| File | Line | Text |
|------|------|------|
| ARCHITECTURE.md | 3 | "hyperlocal 10-minute delivery" |
| PRD.md | 5 | "10-minute delivery" |
| PRD.md | 12 | "gig-economy riders with a 10-minute target" |
| DARK_STORE_OPS.md | 5 | "10-minute delivery promise" |
| SLA_SLO.md | 5 | "Our promise of 10-minute delivery" |
| README.md | 24, 152 | "10-minute delivery" |
| ARCHITECTURE.md | 224, 393 | "10-minute delivery promise" |

---

## 3. Phase Numbering Inconsistencies

### 3.1 MCP Consumer Gateway Phase

| Doc | Phase | Correct? |
|-----|-------|----------|
| ROADMAP.md | Phase 4 | ✅ (pulled forward from 5) |
| PRD.md | Phase 4 | ✅ |
| ECOSYSTEM_FUTURE_PROOF.md | Phase 4 | ✅ |
| ECOSYSTEM_SERVICES.md | Phase 4 | ✅ |
| _(removed)_ | — | TODO.md deleted in deep clean |

### 3.2 Subscription / Loyalty Phase

| Doc | Phase | Correct? |
|-----|-------|----------|
| ROADMAP.md | Phase 5 | ✅ (deprioritized from 4) |
| PRD.md | Phase 5 | ✅ |
| ECOSYSTEM_FUTURE_PROOF.md | Phase 5 | ✅ |
| buyer-app.md | Phase 5 | ✅ |
| ECOSYSTEM_SERVICES.md | Phase 5 | ✅ |

### 3.3 README.md Missing Phase 7

README.md feature table (lines 950-952) only goes up to Phase 6. Phase 7 restaurant marketplace header exists in ROADMAP.md and PRD.md but not in README.md.

---

## 4. Doc Coverage Gaps

### 4.1 Apps Missing Design Docs for Phase 4+ Features

| Feature | App | Phase | Has Design Doc? |
|---------|-----|-------|-----------------|
| BNPL/Pay Later | buyer-app | 4 | ✅ (in buyer-app.md, added Round 7) |
| Fleet Ops Console | admin-app | 2 | ✅ (in admin-app.md, added Round 7) |
| Rider Economics | delivery-app | 2 | ✅ (in delivery-app.md, added Round 7) |
| Restaurant Marketplace | buyer-app | 7 | ✅ (in ROADMAP.md + PRD.md, added Round 7) |
| Pharmacy Delivery | — | 4 | ❌ Only one-line mention in PRD.md |
| Category Expansion | — | 4 | ❌ Only one-line mention |
| Smart Substitutions V2 | picker-packer-app | 4 | ❌ Referenced but not designed |
| Micro-Kitchen Operations | kitchen-app | 4 | ❌ Only one-line mention |

### 4.2 ADR Sequence Gaps

Present ADRs: 002, 010, 011, 013, 014, 021, 022, 023, 024, 025, 026, 027, 028, 029, 030, 031, 032, 033, 034, 035, 036, 037, 038

Missing: 001, 003-009, 012, 015-020

ADR-015 through ADR-020 were mentioned as created in CHANGELOG Round 5 but don't exist on disk.

### 4.3 Service Design Coverage

| Domain | Services | Design Docs |
|--------|----------|-------------|
| Core Fulfilment (12) | Order, Payment, Dispatch, Logistics, Picker, Inventory, Location, Notification, Payout, Cart, State Machine, Serviceability | Most have dedicated docs |
| Discovery (10) | Catalog, Search, Recommendations, Ratings, User, Delivery Matching, Dynamic Pricing, Analytics, Fraud Detection, Quick Commerce | Most have dedicated docs |
| Ecosystem (3+) | B2B Supply Chain, Content Moderation, Compliance, Pharmacy, Micro-Kitchen, Subscription, ONDC Gateway | Minimal coverage |

---

## 5. Architecture Issues

### 5.1 Service Count Mismatch

DECISIONS.md says "25 services" (3 domains). ECOSYSTEM_SERVICES.md lists services inconsistently. Some documents count 25 total, others reference different numbers.

### 5.2 Auth Architecture Split

Mobile apps use Firebase Auth + JWT in `expo-secure-store`. Web apps use BFF session cookie. This is correct per ADR-024 but creates two auth code paths that must be maintained. DPoP (ADR-025) adds a third dimension. This auth surface area is a maintenance burden at early stage.

### 5.3 Real-Time Sync

Stage 1 uses Firestore `onSnapshot` for mobile. Stage 2 migrates to WebSocket. This dual-phase approach is pragmatic but means every mobile feature built in Stage 1 must be re-architected for Stage 2. The WebSocket migration is the single biggest piece of technical debt waiting to happen.

### 5.4 Monorepo Scale

25 services + 11 apps in a single pnpm workspace. At current doc scale (zero code) this is fine, but at 100K+ lines of code, the monorepo will become a build bottleneck unless `pnpm --filter` and CI caching are optimized from day 1.

---

## 6. Operational Risks

### 6.1 Rider Economics (HIGH)

35% annual rider churn, earnings erosion from oversupply, Karnataka welfare fee ₹0.50/delivery. The rider economics features added to delivery-app.md this round are table-stakes. This is the single biggest operational risk not yet coded.

### 6.2 Regulatory Compliance (HIGH)

- FSSAI: 9 notices to Swiggy Instamart Jul 2026
- CCPA: Dark pattern penalties up to ₹44L
- Karnataka: Gig welfare fee accrual required from day 1
- Haryana/Delhi: EV fleet transition mandates
- 10-min claim: Government ban on marketing language

None of these are coded. The compliance counters exist only in docs.

### 6.3 Dispatch IP (MEDIUM)

The dispatch engine is the proprietary moat. Nearest-rider (Phase 1) is commodity. Scoring (Phase 2) is competitive. Agentic dispatch (Phase 3+) is defensible. Need to prioritize dispatch investment over feature work.

### 6.4 Multi-App Distribution (MEDIUM)

7 mobile apps means 7× App Store deployments, 7× review processes, 7× push notification certificates, 7× crash reporting configs. This operational overhead is not documented anywhere. At zero code it's invisible; at launch it's a bottleneck.

---

## 7. Structural Recommendations

### Immediate Fixes (Round 8)
1. Fix SETUP.md app count (11 instead of 9) ✅
2. Fix CONTRIBUTING.md app count ✅
3. Fix UI_UX_SYSTEM.md app count + dark-store-app refs ✅
4. Fix AB_TESTING.md app count + dark-store-app refs ✅
5. Fix APP_ARCHITECTURE.md app count for Sentry ✅
6. Fix CRASH_REPORTING.md — mark dark-store-app as Archived ✅
7. Fix ANALYTICS_INSTRUMENTATION.md — mark dark-store-app as Archived ✅
8. Fix API_VERSIONING.md — mark dark-store-app as Archived ✅
9. Fix INVENTORY_SYSTEM.md — replace dark-store-app ref ✅
10. Fix ARCHITECTURE.md diagram — add manager-app (6 of 11 shown) ✅
11. Replace "10-minute delivery" marketing language with "ultra-fast delivery" — PRD.md, README.md, ARCHITECTURE.md, SLA_SLO.md, DARK_STORE_OPS.md ✅
12. Add Phase 7 to README.md feature table ✅

**Note:** Remaining "10-minute" refs in ARCHITECTURE.md (SLA table), FAILURE_MODES.md, DECISIONS.md, and technical docs are
internal engineering targets, not marketing claims. The Jan 2026 ban applies to external marketing/branding language.
These internal refs are correct — the SLA target is still ~10 min.

### Next Design Docs to Write
1. Pharmacy delivery module design
2. Category expansion framework
3. Smart Substitutions V2 (ML layer)
4. Micro-kitchen operations model
5. Service design for: Compliance Service, Pharmacy Service, Micro-Kitchen Service

### Architectural Debt to Track
1. WebSocket migration plan (Firestore → WS for mobile)
2. Multi-app deployment pipeline automation
3. Auth code path consolidation (Firebase + BFF + DPoP = 3 paths)
4. Monorepo CI optimization at scale

---

## 8. Session Summary

**Round 7 (this session) accomplished:**
- Created `rider-onboarding-app.md` — new app doc for rider KYC/onboarding
- Created Fleet Ops Console section in `admin-app.md`
- Created BNPL/Pay Later section in `buyer-app.md`
- Created rider economics & retention features in `delivery-app.md`
- Created Phase 7 Restaurant Food Marketplace in `ROADMAP.md` + `PRD.md`
- Fixed PRD.md actor list (5→10 roles)
- Archived `dark-store-app.md`
- Updated `APP_ARCHITECTURE.md`, `CONTEXT.md`, `CHANGELOG.md`, `ECOSYSTEM_FUTURE_PROOF.md`

**Remaining: 11+ files still have stale app counts or dark-store-app references.**
**Pattern:** Each round of changes creates new inconsistencies faster than they're fixed. Recommend a doc consistency check step in the CI pipeline after Round 8.
