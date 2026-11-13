# Faltu Gap Matrix — Swiggy patterns vs Faltu evidence

**Status:** Partial  
**Last reviewed:** 2026-11-13  
**Scope:** Restaurant food delivery and grocery / quick commerce only.

> Detailed repository inventory and documentation reconciliation: [ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md](../../audit/ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md).

> This is a prioritization aid, not a runtime certification. The rows below preserve earlier comparison findings but do not imply that a feature is shipped, missing, secure or production-ready. Verify current source, composition-root wiring, route authorization, schema, callers and executed tests before acting on any row. For live state, use [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md), [modules/README.md](../../modules/README.md), [API.md](../../API.md), [API_CONTRACT_MATRIX.md](../../API_CONTRACT_MATRIX.md) and the actual application source. Historical REA artifacts are not backend evidence.

## Evidence and status rules

- **Verified source:** direct implementation exists in the current branch source. This alone does not prove operational correctness.
- **Mounted / wired:** route or dependency is connected through the current runtime composition root.
- **Test authored:** regression test exists; execution status must be recorded separately.
- **Executed:** exact-head test/build/CI/device evidence exists and is linked.
- **Unknown / partial:** the available documentation does not establish the capability end-to-end.
- **Planned:** design or roadmap exists; no live capability should be implied.
- **Out of scope:** intentionally excluded from Faltu's product boundary.

Do not mark a row "live" without source + wiring and relevant executed verification. Treat integration, CI and physical-device verification as separate evidence levels.

## In-scope capability review

| Capability / workflow | Earlier comparison | Current audit interpretation | Priority / next evidence |
|---|---|---|---|
| Restaurant discovery → menu → cart → payment → partner prep → rider → delivery | Described as live | Backend modules and app surfaces are documented. Verify buyer and restaurant-client paths, order-state transitions, payment behavior and end-to-end receipts on current HEAD. | P0 — exact-head E2E and app/device evidence |
| Grocery discovery → cart → stock reservation → picking → packing → rider handover → delivery | Described as live | Dark-store and inventory packages are documented. Do not infer accurate stock, safe substitutions or warehouse readiness from package presence. | P0 — concurrency, stock adjustment, pick/pack and handover verification |
| Buyer Food/Grocery context switch | Partial | A two-vertical switch is a product requirement. Verify address/serviceability carry-over, cart isolation or conversion rules, selected mode persistence and empty/error states in both buyer clients. | P1 — explicit UX and automated flow tests |
| Cart behavior when store/mode/address changes | Gap reported | High-impact correctness risk: no silent item removal, repricing or fulfilment change. Show the exact changes and require buyer confirmation before applying destructive cart mutations. | P0 — cart lifecycle contract and E2E tests |
| Restaurant partner new-order alerts, accept/reject and prep-delay recovery | Partial/absent in older matrix | Current docs describe notification and partner order-board work, but the alert, lifecycle and closed-app delivery guarantees need exact runtime/device evidence. | P0 — alert delivery, timeout and duplicate-action tests |
| Dark-store scan/pick, substitution, QC, packing and staging | Partial in older matrix | Current module inventory documents darkstore and inventory capabilities; separate picker/mobile workflow completeness remains unproven by that inventory alone. | P1 — role authorization, item accuracy, offline and exception tests |
| Rider offer, assignment, GPS freshness, pickup, proof, COD and delivery | Described as live | `docs/SWIGGY_SYNC_MAP.md` records historical API/WS receipts. Re-run critical paths on current HEAD; stale location and offline/process-death behavior require device checks. | P0 — assignment races, entitlement, GPS and POD verification |
| Support cases, cancellations, returns and refunds | Described as live | Support and returns modules exist; payment truth, refund authorization, case linkage, idempotency and finance reconciliation must be independently verified. | P0 — refund concurrency, policy and ledger reconciliation |
| Partner onboarding and verification | Listed as absent | No conclusion from app screens or an old comparison. Verify current onboarding schema, approval state, tenant binding, evidence storage, access auditing and privacy policy. | P1 — security/privacy design review before implementation |
| Partner complaint visibility and resolution | Listed as absent | Support module presence does not prove timely partner visibility or ownership. Verify assignment, notification, SLA, audit trail and closure. | P1 — support/partner E2E |
| Notifications across buyer, partner and rider | Partial | Durable inbox, push and WebSocket have different guarantees. Verify each separately, including revoked tokens, retries, offline recovery and deduplication. | P0 — provider/device and replay tests |
| Serviceability and customer ETA | Described as partial/live in different docs | Distinguish pre-order store eligibility from post-order rider dispatch and stage ETA. Show last confirmed update and avoid fabricated certainty during dependency failure. | P0 — measurement baseline and checkout revalidation |
| Search and catalog relevance | Partial | Keep exact search deterministic and catalog-grounded. LLM search is not a prerequisite; model output must never create products, attributes, prices or stock. | P2 — query evaluation and latency baseline first |
| Partner/rider/picker/admin reporting | Several surfaces listed | Workspace existence is not role workflow completeness. Validate data permissions, store scope, auditability, empty states and action outcomes per app. | P1 — role-by-role acceptance matrix |
| Membership, ads, voucher wallet and referrals | Older list calls these gaps | These are commercial options, not parity requirements. First establish contribution margin, redemption economics, fraud exposure and operational cost. | P3 — defer until unit economics support it |
| CI and release evidence | Historical runs reported runner allocation failures | Source/test presence must not be called a green build. Record current workflow run, runner, step-level results and app/device evidence. | P0 — restore actionable CI and exact-head gates |

## Explicitly out of scope

Do not create Faltu requirements from Swiggy businesses that are outside its product mandate:

- Dine-in, restaurant reservations and bill splitting.
- Events, ticketing and train/PNR food.
- Rides, travel concierge or generic parcel pickup/drop.
- Pharmacy or unrelated retail categories.
- B2B distribution as a consumer-facing vertical.
- Cloning proprietary Swiggy brand assets, naming, private APIs or internal architecture.

## Prioritized decision queue

1. **P0 — Prove the core lifecycle:** buyer, restaurant partner, picker/dark-store and rider paths with real authorization boundaries, money/stock invariants, idempotency and recovery.
2. **P0 — Make failures observable:** exact-head CI execution, durable notification behavior, refund/payment reconciliation, dispatch/GPS freshness and inventory discrepancy signals.
3. **P1 — Close role workflow gaps:** partner alerting and issue resolution, dark-store exception flows, rider offline/process-death recovery, admin/support audit trails.
4. **P1 — Validate buyer cart and serviceability:** address/mode/store changes must be explicit; checkout must revalidate price, availability and serviceability.
5. **P2 — Optimize only with evidence:** search relevance, picker batching and stage ETA should be measured before introducing new algorithms or infrastructure.
6. **P3 — Defer monetization extras:** membership, ads and loyalty only after repeat-order economics, operational capacity and fraud controls are measured.

## Source references

- [Swiggy public business overview](https://www.swiggy.com/corporate/our-business/)
- [Swiggy official grocery developer flow](https://mcp.swiggy.com/builders/docs/build/recipes/order-groceries/)
- [Faltu implementation status](../../IMPLEMENTATION_STATUS.md)
- [Faltu module inventory](../../modules/README.md)
- [Faltu API reference](../../API.md)
- [Faltu API contract matrix](../../API_CONTRACT_MATRIX.md)
- [Faltu tri-app lifecycle evidence](../../SWIGGY_SYNC_MAP.md)

## Audit limitation

This review was GitHub/API and public-source based. It did not execute repository tests, local builds, staging flows or physical-device scenarios. It therefore does not certify implementation, CI health or release readiness.
