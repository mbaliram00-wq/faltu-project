# Swiggy Ecosystem Research & Faltu Audit

**Status:** Partial

> For the two Faltu services, start with [Food delivery and Grocery](../../ECOSYSTEM_SERVICES.md). The 2026-12-29 review compares Swiggy's public Food and Instamart descriptions with Faltu's source and local checkout results. The broader audit below retains its original dates.

**Last documentation audit:** 2026-11-13 (source inventory and public-source review; no application code or runtime was changed). The on-device APK evidence below was captured on 2026-10-21 and was not freshly re-pulled in this documentation audit.
**Research-only audit — no Faltu source, config, or data was modified.**

## Scope

All publicly verifiable first-party Swiggy applications and business products, compared against the Faltu monorepo's two consumer services: **Food Delivery** and **Grocery / Quick Commerce**. Other Swiggy businesses are research references only — never Faltu requirements by default.

## Executive summary

Swiggy (NSE: SWIGGY) runs **4 verified first-party Android apps** + 2 primary web surfaces, one membership product family, and several in-app modules/programmes. Since early 2024 Swiggy has shut down four side experiments (Genie, Minis, Pyng, SNACC) and divested/is divesting Lynk — a coherent pattern: **concentrate on food delivery + Instamart quick commerce + dining-out**.

Key numbers (all evidence-based):

- 4 APKs pulled from the user's own device and inspected: consumer, Partner, Delivery, IM Retails Tasks (dark-store ops)
- 4 standalone apps retired: SNACC (Feb 2026), Pyng (Oct 2025), Minis (Aug 2025), Genie (May 2025)
- Consumer app bundles food, Instamart, Dineout, Scenes, IRCTC train food, Bolt (10-min), One/One BLCK membership, Maxxsaver — one app, many modules
- Partner app is React Native + OTA updates with self-serve ads, growth insights, multi-outlet acceptance, prep-delay alerts, rider-handover timers
- IM Retails Tasks is a KnowNuggets-based shift-work app: attendance, shifts, barcode/inwarding, picker QC (expiry/quantity), packing, audit forms, training
- Faltu's current tree has 24 package directories under `packages/modules/*`; 22 are imported by the monolith composition root. Import is not proof of mounted routes, complete functionality or production readiness. See the current [implementation status](../../IMPLEMENTATION_STATUS.md) and [reconciled gap matrix](FALTU_GAP_MATRIX.md).

## Current audit note — 2026-11-13

The research corpus is substantial, but it is not yet a single current, authoritative Swiggy-to-Faltu specification. Treat the APK-derived observations as dated client-artifact evidence, engineering articles as dated public disclosures, and all internal Swiggy backend details as unknown unless directly published. Several older gap-matrix claims and broad status labels need reconciliation with current implementation evidence before they are used as engineering acceptance criteria.

The current architecture references to start from are `docs/standards/SWIGGY_ARCHITECTURE_PATTERNS.md`, `SWIGGY_BACKEND_PATTERNS.md` and `SWIGGY_UI_UX_PATTERNS.md`. The Faltu runtime authority remains `docs/IMPLEMENTATION_STATUS.md`, `docs/modules/README.md`, `apps/backend/monolith/src/server.ts`, actual app routes/screens, tests and runtime verification. Do not infer that a capability is shipped because an app name, module, route, screen or test file exists.

The two in-scope verticals are restaurant delivery and grocery/quick commerce. Dine-in, reservations, events, train ordering and other Swiggy business lines remain explicitly out of scope.

## Document map (mission-required, 2026-10-23)

| Document | Purpose |
|---|---|
| [ECOSYSTEM_INVENTORY.md](ECOSYSTEM_INVENTORY.md) | Verified apps, web properties, business experiences, lifecycle |
| [TARGET_REGISTER.md](TARGET_REGISTER.md) | Target identity, version, artifact source, access, REA capability coverage |
| [EVIDENCE_LEDGER.md](EVIDENCE_LEDGER.md) | Observations, Evidence IDs, confidence, source locations, unknowns |
| [CUSTOMER_JOURNEYS.md](CUSTOMER_JOURNEYS.md) | End-to-end consumer workflows and edge states |
| [PARTNER_DELIVERY_OPERATIONS.md](PARTNER_DELIVERY_OPERATIONS.md) | Merchant, delivery and verified fulfillment workflows |
| [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) | Conceptual system diagram, observed vs inferred boundaries |
| [UX_BENCHMARK.md](UX_BENCHMARK.md) | Evidence-backed UX and operational findings |
| [FALTU_GAP_MATRIX.md](FALTU_GAP_MATRIX.md) | Prioritized Faltu improvement opportunities (current) |
| [NEXT_INVESTIGATIONS.md](NEXT_INVESTIGATIONS.md) | Unanswered questions and next REA tasks |

## Document map (prior research, 2026-10-21)

| Document | Purpose |
| [APPLICATION_INVENTORY.md](APPLICATION_INVENTORY.md) | Every app/portal with evidence status |
| [PRODUCT_ECOSYSTEM_MAP.md](PRODUCT_ECOSYSTEM_MAP.md) | How the products fit together (Mermaid) |
| [TARGET_REGISTER.md](TARGET_REGISTER.md) | REA targets: identity, digests, access status |
| [CONSUMER_EXPERIENCES.md](CONSUMER_EXPERIENCES.md) | Food, grocery, dining, train, membership |
| [RESTAURANT_PARTNER_WORKFLOWS.md](RESTAURANT_PARTNER_WORKFLOWS.md) | Merchant app + web portals |
| [DELIVERY_PARTNER_WORKFLOWS.md](DELIVERY_PARTNER_WORKFLOWS.md) | Food vs grocery delivery operations |
| [DARK_STORE_FULFILMENT.md](DARK_STORE_FULFILMENT.md) | IM Retails Tasks / dark-store ops |
| [B2B_SUPPLY_CHAIN.md](B2B_SUPPLY_CHAIN.md) | Lynk — research reference only |
| [END_TO_END_JOURNEYS.md](END_TO_END_JOURNEYS.md) | Actor journeys with exceptions |
| [ARCHITECTURE_HYPOTHESES.md](ARCHITECTURE_HYPOTHESES.md) | Observed vs Documented vs Inferred vs Unknown |
| [REA_EVIDENCE_LEDGER.md](REA_EVIDENCE_LEDGER.md) | Evidence IDs, source, confidence |
| [PUBLIC_ENGINEERING_SOURCES.md](PUBLIC_ENGINEERING_SOURCES.md) | Swiggy Bytes fetch register — URL, date, class, quotes, transport failures |
| [FALTU_GAP_MATRIX.md](FALTU_GAP_MATRIX.md) | Capability gap vs actual repo state (see mission-required version above) |
| [FALTU_RECOMMENDATIONS.md](FALTU_RECOMMENDATIONS.md) | P0–P3, justified, acceptance criteria |
| [E2E_TEST_PLAN.md](E2E_TEST_PLAN.md) | Critical journeys + failure cases |
| [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) | Staged plan (food + grocery only) |

## Current Faltu evidence boundary

The current source-tree reconciliation is recorded in [the 2026-11-13 ecosystem documentation audit](../../audit/ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md). This page's Android APK and manifest evidence remains a 2026-10-21 snapshot. No fresh APK download, runtime interaction, network inspection, or current Swiggy app version check was part of the November 13 reconciliation. Do not describe artifact strings or permissions as proof of server behavior.

## Method and limits

- **REA (Reverse Engineer Anything) v6.4.0 toolset** on the user's own Android device (moto g85, serial `ZA22347M3M`) — package resolution, full APK-set pulls, aapt2 manifest/badging/xmltree analysis, old-aapt string-pool mining, RN JS bundle keyword mining. All evidence IDs in [TARGET_REGISTER.md](TARGET_REGISTER.md) / [REA_EVIDENCE_LEDGER.md](REA_EVIDENCE_LEDGER.md).
- **Public web evidence:** official press releases (swiggy.com/corporate), store listings, IRCTC eCatering pages, instamart.in, financial press. **Not** Swiggy engineering posts: the 2026-10-21 audit did not fetch the engineering blog — tracked with explicit URL/transport records in [PUBLIC_ENGINEERING_SOURCES.md](PUBLIC_ENGINEERING_SOURCES.md).
- **Not done:** network interception of Swiggy APIs (ToS/privacy red line), login-protected surfaces, third-party APK mirrors, iOS artifacts. Every Swiggy private backend claim therefore stops at what the client artifacts show; backend architecture is Inferred only.
- **Definitions:** *Verified active* / *Partially verified* = checked on-device or via an authoritative public source, with date. *Legacy/possibly discontinued* / *removed* = press + company statement. *Unverified* = believed but not checked. *Unknown* = could not be established.
- Evidence IDs are abbreviated (`ev_` + first 16 hex of the 64-char ID); REA's session store does not persist across tool restarts, so the SHA-256 digests in [TARGET_REGISTER.md](TARGET_REGISTER.md) are the stable reproduction anchors.

Date of audit: **2026-10-21**.
