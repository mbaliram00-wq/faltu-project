# Product Requirements Document

**Last Updated:** 2026-07-24
**Status: Planned** (product intent — not a runtime contract)

> WerOne — Hyperlocal q-commerce. Ultra-fast delivery. Dark-store & restaurant partners.
> Engineering live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).

## Product Thesis

**The promise is 10 minutes.** Not "same-day." Not "within an hour." Ten minutes from order placement to doorstep.

WerOne operates a hybrid model: small WerOne-owned dark stores for essentials and Partners for food. Both are served by
gig-economy riders with an ultra-fast target. The Buyer never enters the store/kitchen.

**Target market:** Indian urban neighborhoods (2-3 km delivery radius per dark store). Initial launch: Gurgaon NCR.

## Actors

| Actor | App | Core Job |
|-------|-----|----------|
| **Buyer** | `buyer-app` | Discover products, place orders, track delivery, rate experience |
| **Rider** | `delivery-app` | Receive dispatch, navigate, pick up, deliver |
| **Picker** | `picker-packer-app` | Pick items from store shelves, scan barcodes, handle shortages |
| **Packer** | `picker-packer-app` | Verify picked items, pack bags, weight check, rider handoff |
| **Chef / Kitchen Staff** | `kitchen-app` | Prepare food orders, station management, plating |
| **Partner** | `partner-app` | Manage catalog/menu, monitor sales, track settlements |
| **Manager** | `manager-app` | Multi-store oversight, team scheduling, inventory, compliance |
| **Support Agent** | `support-agent-app` | Ticket queue, refund processing, AI-assisted replies |
| **Supplier** | `supplier-app` | B2B inventory management, order fulfillment, pricing, settlements |
| **Admin** | `admin-app` | Fleet health, dispatch override, system config, fraud, ads |

## Core User Flows

### Flow 1: Buyer Places an Order

1. Buyer selects location → app determines nearest dark store or Partner
2. Product catalog loads (filtered by `storeId` — hyperlocal constraint)
3. Buyer adds items to cart → cart validates real-time availability
4. Checkout → Order created (CREATED) → Payment session (PENDING_PAYMENT)
5. Payment completes → Webhook fires → Order confirmed (PAYMENT_CONFIRMED)
6. Buyer sees live order tracking with push notifications on every state change

**Acceptance Criteria:**

- Product queries always scoped to `storeId`
- Order creation is idempotent (fingerprint: `userId + vendorId + totalAmount`)
- Payment webhook idempotent (dedup via `processed_webhooks` table)

### Flow 2: Dark Store Fulfills

1. Picker/Chef receives order → accepts (STORE_ACCEPTED)
   - 90-second acceptance timeout (server-side, not app)
2. Picker picks items or Chef prepares food (PICKING/PREPARING) — row-level locks prevent oversell
3. All items ready → READY_FOR_PICKUP
4. Dispatch auto-assigns nearest rider

### Flow 3: Rider Delivers

1. Rider receives offer → accepts → navigates to store (ASSIGNED)
2. Picks up order → navigates to Buyer (IN_TRANSIT)
   - Buyer sees live rider location (Firestore listener)
   - ETA from Logistics service (never client-computed)
3. Confirms delivery (DELIVERED) → triggers payout processing

### Flow 4: Financial Settlement

1. DELIVERED triggers POST to Payout service
2. Calculate rider + Partner earnings (idempotent upsert by orderId)
3. Weekly batch: aggregate PENDING → create settlements → mark SETTLED
4. All monetary values in paisa (integer). Never floats.

## Edge Cases

| ID | Scenario | Handling | | | --- | --- | --- | --- | | EC-1 | Payment failure mid-checkout | Order stays
PENDING_PAYMENT. Soft reservation TTL expires. | | EC-2 | Out of stock during picking | `INSUFFICIENT_STOCK` error.
Buyer notified. Full cancel (partial fulfillment: Phase 2). | | EC-3 | Duplicate Razorpay webhook |
`INSERT ON CONFLICT DO NOTHING` on `processed_webhooks`. Return 200. No double settlement. | | EC-4 | Rider
rejection/timeout | Re-assign next nearest rider. Escalation: admin force-assign. | | EC-5 | Two concurrent orders for
last unit | `SELECT FOR UPDATE` row lock. One succeeds, one fails at pick stage. | | EC-6 | Firestore listener
disconnect | App detects disconnect, shows stale-data indicator, fallback polling. | | EC-7 | AI assistant hallucinates
product | Guardrails reject ungrounded response. Fallback: "I couldn't find that. Try searching manually." Logged as
eval dataset entry. | | EC-8 | AI assistant timeout (>5s) | Deterministic fallback: skip LLM stages, return keyword
search results. Phase 2: async pre-computation. | | EC-9 | MCP mandate expired (TTL exceeded) | Session invalidated.
Return `410 Gone` with `X-Retry-After`. Agent must re-create checkout. | | EC-10 | MCP consumer gateway rate-limited |
Return `429 Too Many Requests` with `Retry-After`. Agent backs off exponentially. | | EC-11 | AI agent requests
out-of-catalogue item | MCP `search_products` returns empty. Agent must clarify or adjust query. No hallucinated
fallback. | | EC-12 | Subscription payment fails mid-cycle | Grace period: 7 days. Accrued Z-Coins frozen. Priority
dispatch revoked. Points forfeited after 30 days. |
| EC-13 | Buyer receives spoiled/expired item | Auto-initate return + full refund. FSSAI compliance report generated if applicable. Evidence upload via support chat. |
| EC-14 | Rider's vehicle is non-EV in EV-mandate city | Dispatch blocks non-compliant rider assignment. Fleet telemetry flag elevated to admin. |
| EC-15 | Gig worker crosses 90-day engagement threshold | Compliance service triggers social security registration. Central portal sync activated. |
| EC-16 | Buyer forgets item after checkout | Add After Checkout window (5 min post-payment) allows cart addition without duplicate order. Original delivery timeline preserved. |
| EC-17 | Return pickup fails (rider cannot reach buyer) | Retry once. If second attempt fails, store credit issued. Returned item marked for disposal if perishable. |

## Success Metrics

| Metric | Target | Measurement | | | --- | --- | --- | --- | | Order-to-delivery time | p95 < 10 min | CREATED →
DELIVERED timestamps | | Order success rate | > 95% | DELIVERED / total created | | Payment success rate | > 98% |
Successful webhooks / sessions | | Cancellation rate | < 5% | FAILED / total orders | | Rider dispatch time | < 60s |
READY_FOR_PICKUP → ASSIGNED | | Stock accuracy | > 99% | Successful picks / total attempts | | Settlement accuracy |
100% | Zero double settlements | | App cold start | < 2s | Mid-range Android | | API p99 latency | < 200ms | API Gateway
| | AI assistant conversion rate | > 15% | `cart_added / assistant_invoked` | | AI assistant p95 latency | < 5s |
Session start → cart returned | | MCP gateway p99 latency | < 200ms per tool call | MCP server logs | | Subscription
renewal rate (monthly) | > 60% | Active subs at month end / start | | Subscription renewal rate (quarterly) | > 40% |
Active subs at quarter end / start | | Premium gourmet dark-store AOV | > ₹700 | Revenue / gourmet order count | |
Agentic experiment velocity | > 10 experiments/month active | Unique experiment IDs in flight |

## Feature Priority

### Phase 1 — MVP (Current) ✅

Product discovery, cart, Razorpay payments, 8-state order machine, real-time tracking, rider dispatch, live location,
dark-store picking, push notifications, financial settlement, admin telemetry.

### Phase 2 — Growth

WebSocket push layer, Redis dispatch with surge detection, partial fulfillment, coupons/promos, rider earnings
dashboard, rider economics & retention features (last-order-near-home, transparent earnings, fatigue management),
**rider-onboarding-app** (KYC/document upload/liveness/training), **Fleet Ops Console** (Eagle Eye Pro for dispatch
supervisors), multi-store management, event-driven services, ML ETA engine, demand forecasting, event-sourced orders
(CQRS), multi-city deployment.

**New this round:** **Compliance Service** (gig worker registration, state welfare fee tracking, Shram Suvidha portal sync — regulatory deadlines are immediate, not Phase 5), **EV Fleet Telemetry** (track vehicle type compliance per city mandate), **Add After Checkout** (buyer-app: post-payment item addition within 5-min window), **Returns Module** (dedicated `RETURN_REQUESTED` state, return pickup flow, AI image classification for claims). See [EV_FLEET_TRANSITION.md](EV_FLEET_TRANSITION.md), [GIG_WORKER_COMPLIANCE.md](GIG_WORKER_COMPLIANCE.md), [REVERSE_LOGISTICS.md](REVERSE_LOGISTICS.md).

### Phase 2.5 — AI Foundation

- AI Gateway Service — centralized LLM access with model routing, caching, fallback chain, cost tracking
- Semantic Search RRF Fusion — wire Qwen2 embeddings into Typesense via Reciprocal Rank Fusion for hybrid search
- AI Reorder Button — one-tap reorder from order history via single LLM call

### Phase 3 — Growth & Monetisation

- **Private Labels Launch** — Start with staples, home cleaning, dairy. Margins 25-40% vs 9% third-party. Target 25%
  mix. Instamart Noice benchmark. **CRITICAL — #1 profitability lever.**
- **Retail Media / Ad Platform** — Sponsored search, cart injection, brand shelves. Build after 100K+ orders/month.
  ₹4,900 Cr industry ad market. **HIGHEST margin revenue lever.**
- **Supplier App** — Mobile app for B2B supply chain suppliers. Inventory, orders, pricing, settlements.
- Dark Store Layout Optimization — Fishbone layout, velocity-based SKU placement, picker heat mapping.
- Smart Substitutions V1 — deterministic substitution engine (cosine + price + brand) when item is OOS

### Phase 3.5 — Identity Platform

- Passkeys — passwordless auth with WebAuthn for buyers and riders
- BFF (Backend for Frontend) — token management, session refresh, payload shaping per app surface
- DPoP (Demonstrating Proof of Possession) — sender-constrained token binding to prevent replay
- SCIM — automated user provisioning/deprovisioning for enterprise partners
- Session Manager — centralized session lifecycle across all apps
- Security Center — fraud detection, account activity audit, device trust scoring
- ReBAC (Relationship-Based Access Control) — authorization via entity relationships

### Phase 4 — Smart Commerce

- MCP Consumer Gateway — UCP/AP2 protocol for AI agent ordering
- Pharmacy Fulfilment — regulated supply chain with prescription validation
- Micro-Kitchen — in-store food prep (Blinkit Bistro / Zepto Cafe pattern)
- Premium Gourmet Vertical — private-label fresh produce with dedicated dark stores
- Category Expansion — partner-fulfilment for regulated utilities (LPG)
- Smart Substitutions V2 — ML reasoning layer on top of V1 acceptance data
- **BNPL/Pay Later** — LazyPay/Simpl/ZestMoney at checkout for orders >₹499. Drives AOV +20-30%.

### Phase 5 — AI-Native Commerce

- AI Shopping Assistant — multi-prompt state graph (ADR-021, Uber Eats pattern)
- LLM-Enhanced Substitutions V2 — reasoning layer on top of V1 acceptance data

#### Deferred

- Voice Commerce — on-device Whisper STT + LLM for Hinglish ordering (pulled forward to Phase 2 — competitive window closing)

### Phase 6 — Autonomous Commerce

- Agentic Experimentation — 7-agent Signal→Content automated A/B pipeline
- Social Listening — compliance-first Reddit/social monitoring for brand intelligence
- Dark Store Robotics — AMR picking, predictive maintenance, event-driven integration

### Phase 7 — Restaurant Food Delivery Marketplace *(Deferred: 2028+)*

- Restaurant listing, food catalog, and discovery within buyer-app
- Dedicated food rider pool with food-specific dispatch scoring
- Late-night food module (11 PM - 3 AM, high AOV, low competition)
- Restaurant onboarding via extended partner-app
- Aggregator API integration (Swiggy/Zomato comparison for restaurant acquisition)
- **Prerequisites:** Phase 1-6 operational in 10+ cities, profitable q-commerce, 500+ dark stores

## Design & User Experience

The WerOne experience is defined by **Liquid Design**—a premium, high-speed interface that reflects the efficiency of
our logistics.

**Design Specification:** [UI_UX_SYSTEM.md](UI_UX_SYSTEM.md)

- **Speed as Aesthetic**: Animations are used to mask network latency and provide instant feedback.
- **Visual Trust**: Clean, high-contrast interfaces for riders and partners in high-stress environments.
- **Cohesion**: A unified design language across all 11 apps (10 active + 1 archived).

## Non-Functional Requirements

| Requirement | Target | | | --- | --- | --- | --- | | Availability | 99.9% (6 AM – midnight) | | Concurrent users |
10,000 per city (Stage 1) | | Data retention | Orders: 7 years. Rider location: 30 days. | | PII compliance | DPDP Act.
No PII in logs. | | Payment compliance | PCI-DSS Level 4 (via Razorpay) |
