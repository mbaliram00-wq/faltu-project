# Ecosystem Future-Proof Analysis — 2026 (Refined)

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> **Context (updated):** Stage 1 **code exists** (monolith + order/payment/inventory + WS gateway). This document remains a
> **build-order / prioritization guide** for what to scaffold next — not a claim that the product is complete.
> Live reality: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).
>
> Analysis synthesised from industry reports (Blinkit, Zepto, Swiggy Instamart, DoorDash, etc.).

---

## 0. Executive Summary — The 5 Convictions

1. **Build the core order flow first — not the ecosystem.** Stage 1 backend already has order/payment/inventory HTTP. Next: real client apps and remaining domains. Everything else is noise until you have a working 10-min delivery in one city.

2. **Retail media is the #1 revenue lever after core — but only after you have order volume.** Blinkit/Zepto generate ₹4,900 Cr in ads. But ads only work at scale. Build the ad platform when you hit 100K orders/month, not before.

3. **Private labels are the #1 profitability lever, not subscriptions.** Instamart's Noice: 40-60% margins vs 15-25% commission. Private labels contributed 25% of Instamart's mix. Subscriptions? Zepto tried 3, killed 2. Blinkit leads without one.

4. **MCP/Agentic commerce is mandatory but not urgent.** Build for humans first (2026). Add MCP/UCP/ACP when you have catalog data worth querying (2027). Protocol wars are settling; don't chase them yet.

5. **Regulatory compliance is existential, not optional.** FSSAI notices (9 to Swiggy Instamart Jul 2026), Karnataka gig welfare fee (₹0.50/delivery), Haryana EV mandate, CCPA anti-dark-pattern rules. Build compliance into the architecture from day 1.

---

## 1. Current Reality

| Dimension | Status |
|-----------|--------|
| Code | **Zero lines.** 56 markdown files, 23 ADRs, 0 commits |
| Apps documented | 11 (10 active, 1 archived) — all docs-only |
| Services documented | 8 monolith modules (Stage 1), ~30 targets (Stage 2+) — all docs-only |
| Shared packages | 12 `@faltu/*` — all docs-only |
| Infrastructure | None. No Docker, K8s, CI/CD, terraform |
| Origin | AI-generated (aider + qwen3:4b), started 2026-07-17 |

### What needs to be built (in order):

```
Phase 1 — MVP (3 months)
└── buyer-app + delivery-app + picker-app + order/payment/dispatch → one city

Phase 2 — Foundation (3-6 months)
└── catalog + inventory + analytics + partners + admin/manager apps + compliance + EV fleet + returns + Voice Service (:3029)

Phase 3 — Growth (6-12 months)
└── private labels + retail media + B2B supply chain + supplier app

Phase 4 — Scale (12-18 months)
└── MCP/agentic commerce + pharmacy + micro-kitchen + dark store layout ML

Phase 5 — Defense (18-24 months)
└── compliance automation + EV fleet + fraud ML + subscriptions + robotics
```

---

## 2. Market Reality Check (July 2026)

| Metric | Value | Source |
|--------|-------|--------|
| India QC market | ₹1.08L Cr ($13B), 40% YoY | Equirus, Jul 2026 |
| Dark stores (top 5) | 6,650+ | Bernstein, Jul 2026 |
| Blinkit stores | 2,511 (+289 in 3 mo) | Bernstein, Jul 2026 |
| Zepto IPO | ₹11,000-12,000 Cr, Jul-Sep 2026 | SEBI |
| Ad revenue (3 platforms) | ₹4,900 Cr projected FY26 | Datum Intelligence |
| Blinkit adj. EBITDA | +₹37 Cr (Q4 FY26) | Eternal |
| Blinkit market share | 44-46% | Industry |
| Blinkit pick time | 55s avg (90s→55s via layout) | Industry reports |
| Instamart private label mix | 25% of sales | Instamart |
| Premium grocery | Blinkit Gourmet, Zepto Select, FirstClub | Multiple, Jul 2026 |
| Zepto Cafe revenue | ₹1,000 Cr (700% YoY) | ET, scaled down Jun 2026 |
| B2B (Zomato Hyperpure) | ₹1,840 Cr/qtr, 93% YoY | Zomato |
| ONDC active sellers | ~167K of 760K registered (22% activation) | ONDC |
| Agentic commerce | MCP under Linux Foundation, 97M+ SDK downloads | Multiple |
| EV mandate (Haryana) | No new ICE in NCR fleets from Jan 1, 2026 | Haryana Govt |
| Karnataka gig fee | ₹0.50/delivery (2W) + 1% on payouts | Karnataka Act |

---

## 3. BUILD ORDER — What to Build, When, Why

> **Stage 1 architecture:** All Phase 1 and Phase 2 backend components ship inside the **monolith** (`apps/backend/monolith/`, `:3000`) as `packages/modules/*/` packages. The port numbers listed below are the monolith's route prefixes — there are no standalone processes until extraction thresholds (see [ADR-043](adr/043-single-language-mvp.md)) are crossed. Services listed in Phase 2+ are extracted from the monolith into standalone deployments when their specific extraction trigger fires.

### 3.1 Phase 1 — MVP (0-3 months): Core Order Flow

Build **one city, one dark store, one Partner** first. Prove ultra-fast delivery works before expanding.

All Stage 1 backend components ship as a **single TypeScript monolith** at `apps/backend/monolith/` (`:3000`) plus a WebSocket gateway at `apps/backend/ws-gateway/` (`:3001`). The port numbers listed below are the monolith's route prefixes, not standalone processes. See [ADR-043](adr/043-single-language-mvp.md) for extraction triggers.

**Must build:**
| Component | Route/Prefix | Why | Reference |
|-----------|-----|-----------|--|
| **buyer-app** (Expo/RN) | — | Order entry point | Core |
| **delivery-app** (Expo/RN) | — | Delivery execution | Core |
| **picker-packer-app** (Expo/RN) | — | In-store fulfillment | Core |
| **order module** | `POST /orders` | State machine, idempotent creation | Core |
| **payment module** | `POST /payments` | Razorpay, webhook dedup | Core |
| **dispatch module** | `POST /dispatch` | Simple nearest-rider matching | Start simple, iterate |
| **inventory module** | `GET /inventory` | Real-time stock, DECR-based slots | Core |
| **monolith** | `:3000` | Entry point for all apps | Core |
| **ws-gateway** | `:3001` | Real-time push for order state, rider location | Core |

**Explicitly defer:**
- MCP Consumer Gateway (Phase 4 — not needed until catalog exists)
- AI Shopping Assistant (Phase 4 — need order history first)
- Retail Media (Phase 3 — need order volume first)
- Subscriptions (Phase 5 — Blinkit proves it's not needed)
- Robotics (Phase 5 — 1 store, not 50)

**Regulatory compliance from day 1:**
- FSSAI expiry date display on PDP (mandatory — FSSAI issued 9 notices to Swiggy Instamart Jul 2026)
- No "10-min" guarantee text in UI (use "ultra-fast delivery" — avoids Labour Ministry scrutiny)
- Karnataka welfare fee accrual accounting (₹0.50/2W delivery — build the counter now)
- CCPA anti-dark-pattern: no hidden fees, no auto-selection, transparent checkout
- Weight verification badge for variable-weight items (prevents underweight scandals)
- **Compliance Service (:3034) moved from Phase 5 to Phase 2** — Karnataka HC refused stay (Jul 3, 2026), Central Social Security Rules notified (May 2026). Full compliance tracking is a Phase 2 requirement, not Phase 5. See [GIG_WORKER_COMPLIANCE.md](GIG_WORKER_COMPLIANCE.md).
- **EV compliance** — Haryana mandate effective, fleet telemetry must track vehicle type from Day 1. See [EV_FLEET_TRANSITION.md](EV_FLEET_TRANSITION.md).
- **Add After Checkout** — buyer-app Phase 2. Zepto-launched Mar 2026. Post-payment item addition within 5-min window. No duplicate order needed. Proven CX improvement.

### 3.2 Phase 2 — Foundation (3-6 months): Multi-Store, Multi-City

| Component | Why | Reference |
|-----------|-----|-----------|
| **partner-app** (Expo/RN) | Partner catalog/menu management | Replace `restaurant-partner-app` |
| **admin-app** (Web) | Fleet, dispatch override, system config | Core ops |
| **manager-app** (Web) | Multi-store dashboard, team management | Scale ops |
| **support-agent-app** (Web) | Ticket queue, refund console | Customer ops |
| **kitchen-app** (Web/KDS) | Kitchen display, prep timers | Food partners |
| **catalog module** (`/catalog`) | Product/MasterProduct, categories | Monolith module |
| **search** (Typesense) | Typesense BM25 + Qwen2 embeddings | Sidecar, called from catalog module |
| **serviceability** (`/serviceability`) | GeoHash delivery zone check | Monolith module |
| **cart module** (`/cart`) | Soft reservations, TTL management | Monolith module |
| **analytics** (ScyllaDB) | ScyllaDB + Redpanda events | Shared infra |
| **notification module** (`/notifications`) | Push via WebSocket + Firestore fallback | Monolith module |
| **user module** (`/users`) | Auth, profiles, roles | Monolith module |
| **delivery-matching** | Rider scoring, assignment, surge detection | Extracted from dispatch module |
| **Fraud detection V1** | Rule-based: GPS spoofing, device fingerprint, duplicate accounts | See §5.5 |

**Key insight — dark store layout matters more than any feature:**
- Blinkit reduced pick time **90s → 55s** through layout optimization alone (80% of orders from 30% of space)
- Fishbone aisle layout reduces walk distance ~20% vs parallel aisles
- Velocity-based SKU placement (fast-movers nearest packing station)
- **Result:** +35% capacity with zero automation, zero capex

### 3.3 Phase 3 — Growth (6-12 months): Revenue & Scale

#### 3.3.1 🔴 Private Labels (CRITICAL — highest margin lever)

**Industry benchmarks:**
- Instamart Noice: 200→350 SKUs, 25% private label mix, 40-60% margins
- Zepto Relish (meat/eggs): ₹500 Cr ARR, targeting ₹1,000 Cr
- Private label margins: 25-40% vs 9% gross margin on third-party goods
- At Zepto scale: private labels could swing ₹5,905 Cr loss to profitability

**Build order:**
1. Start with 2-3 categories: staples (rice, dal), home cleaning, dairy
2. White-label with contract manufacturers (Instamart uses 70 contract manufacturers for Noice)
3. Launch in partner-app for catalog management
4. Track margin contribution separately in analytics

#### 3.3.2 🟡 Retail Media / Ad Platform (:3035)

**When to build:** Only after reaching 100K+ orders/month. Ads need audience scale.

**Industry benchmarks:**
- ₹4,900 Cr combined ad revenue (Blinkit + Zepto + Instamart) in FY26
- 15% of Blinkit's revenue from ads
- 3-8% conversion vs 1.5-3% Meta/Google
- True ROAS trap: dashboards compute on MRP, not net price — overstates by 40-60%

**Architecture:**
- Sponsored search placements (Brand Shelf — 5-9x ROAS)
- Cart Injection (7-12x ROAS — most underused format)
- Brand Showcase competitor conquesting
- Push notification ads (high CTR, use sparingly)
- Self-serve campaign builder for brands (web app)
- Billing: CPC ₹2-₹22 + CPM ₹120-₹850

#### 3.3.3 🟡 B2B Supply Chain + Supplier App

**Industry benchmark:** Zomato Hyperpure: ₹1,840 Cr/qtr, 93% YoY. 62% of revenue now from NON-restaurant B2B (Blinkit sellers).

**Build:**
- **supplier-app** (Expo/RN): Inventory, orders, pricing, settlements
- B2B catalog with MOQ, delivery windows, bulk pricing
- Route-optimized delivery to multiple restaurant/B2B customers
- Share dispatch infrastructure with QC (same rider network, different queue)

#### 3.3.4 🟡 Premium Gourmet / Category Expansion

**Industry:** Blinkit Gourmet (5 dedicated dark stores), Zepto Select, FirstClub. Premium products priced 20-30% above mass-market.

**Architecture:**
- Dedicated dark store network (or premium section within existing stores)
- Curated catalog: artisanal, imported, organic, private-label premium
- Separate dispatch priority queue
- Target AOV: ₹700+ (vs ₹400-₹550 standard)

**Category expansion order (by margin × frequency):**
1. Beauty & personal care (high margin, high frequency)
2. Pet care (growing 40% YoY)
3. Electronics accessories (high AOV)
4. Home care & cleaning
5. **Pharmacy** (see Phase 4)

#### 3.3.5 🟡 Multi-City Configuration

Externalize all city-level config: delivery fees, surge pricing, operating hours, SLA targets, min order value. Redis-backed, hot-reloadable. Config per city × store type × time of day × demand tier.

### 3.4 Phase 3.5 — Identity Platform (6-9 months): Auth, Authorization & Enterprise Identity

Authentication and authorization are foundational — build this in parallel with Phase 3's revenue features. Every microservice, every app surface, and every external API must authenticate through a single, hardened identity plane.

**Architecture principles:**
- Zero-trust: No request is trusted without proof, even inside the VPC
- Phishing-resistant: Passkeys + DPoP eliminate the weakest link (passwords, bearer tokens)
- Stateless core, stateful edges: Token validation is stateless (JWKS), sessions are stateful (Redis)
- Standards-first: WebAuthn, OAuth 2.1, DPoP (RFC 9449), SCIM 2.0, OpenFGA

#### 3.4.1 🔴 Passkey-First Authentication

Replace passwords with WebAuthn passkeys as the **primary** authentication method. Passwordless from day 1.

| Component | Detail |
|-----------|--------|
| **rpID** | `.faltu.com` (registrable domain suffix) — single rpID across all subdomains (buyer.faltu.com, admin.faltu.com, partner.faltu.com) |
| **Credential storage** | User's platform authenticator (iCloud Keychain, Google Password Manager, Windows Hello) — no server-side secrets |
| **Fallback** | TOTP + recovery codes (not passwords). Password reset loop is the #1 support cost — eliminate it. |
| **Cross-platform** | QR-based cross-device registration (phone camera scans desktop QR → WebAuthn ceremony on phone's authenticator) |
| **Backup** | 12 single-use recovery codes at registration, stored hashed in user-service |

**Why now:** Google/Microsoft/Apple all support passkeys. WebAuthn adoption hit critical mass in 2025-2026. Passkeys eliminate phishing, credential stuffing, and password reset costs.

#### 3.4.2 🔴 BFF Pattern (Backend for Frontend)

Every web app authenticates through a BFF layer at the API Gateway, not directly to the OAuth provider.

**Architecture:**
```
Web App → API Gateway (BFF) → OAuth2 Proxy → Authorization Server
                                      ↓
                                HttpOnly session cookie
```
- API Gateway terminates OAuth 2.1 Authorization Code Flow + PKCE server-side
- Session token delivered as `HttpOnly`, `Secure`, `SameSite=Strict` cookie
- Browser never sees the access/refresh token — eliminates XSS token theft
- BFF handles silent token refresh transparently
- Mobile apps use a separate token path (DPoP-bound) — no BFF for native apps

**Why now:** Bearer tokens in `localStorage` are the #1 XSS attack vector. BFF eliminates this class of vulnerability entirely for web surfaces.

#### 3.4.3 🟡 DPoP Sender-Constrained Tokens (RFC 9449)

All access tokens are bound to a client-held key pair. A stolen token is useless without the corresponding private key.

| Property | Bearer Token | DPoP-Bound Token |
|----------|-------------|------------------|
| Token theft | Full access | Inert (no private key) |
| Replay across clients | Possible | Blocked (thumbprint mismatch) |
| Client proof | None | JKT in token + DPoP proof JWT |
| Revocation on theft | Revoke token | Rotate key pair (no token distribution) |

**Implementation:**
- Client generates `ES256` key pair on first request, stores private key in platform keystore (WebCrypto for web, Keychain for iOS, Android Keystore)
- Every API request includes `DPoP` header with JWK thumbprint and nonce
- Token introspection endpoint validates DPoP proof before returning claims

**Why now:** Phase 3 adds supplier-app and ad-platform — more surfaces, more token exposure. DPoP is the difference between a token leak and a breach.

#### 3.4.4 🟡 Session Manager Service (`:3028`)

Dedicated service for session lifecycle management. Separate from user-service to isolate attack surface and scaling characteristics.

| Property | Value |
|----------|-------|
| **Port** | `:3028` |
| **Backend** | Redis cluster (persistent mode, TLS) |
| **Session TTL** | 24h absolute timeout, 30min idle timeout |
| **Refresh** | Sliding window on active use (resets idle clock) |
| **Termination** | Admin force-kill, user revoke, risk event trigger |
| **Boundary** | One session per device type (mobile + web can coexist) |
| **Event stream** | `session:created`, `session:refreshed`, `session:terminated` → Redpanda |

**Why now:** Current user-service has no session management. Without it, you cannot enumerate active sessions, force-logout on compromise, or enforce concurrent session limits.

#### 3.4.5 🟡 Adaptive Risk Engine

Real-time risk scoring on every authentication and high-value action. Runs as a sidecar to the API Gateway.

| Signal | Source | Weight |
|--------|--------|--------|
| Device attestation | WebAuthn authenticator data + device fingerprint | High |
| Geo velocity | Last N locations from session history | High |
| IP reputation | Third-party feed (AbuseIPDB, VirusTotal) | Medium |
| Impossible travel | Two auths from distant cities within window | Critical |
| Behavioral velocity | Orders/min, failed auth attempts | Medium |
| Browser/OS fingerprint | User-Agent, screen, fonts, canvas | Low |

**Response tiers:**
| Risk Score | Action |
|------------|--------|
| 0-30 | Allow |
| 31-60 | Step-up (TOTP or biometric) |
| 61-85 | Block + flag admin review |
| 86-100 | Block + invalidate all sessions |

**Why now:** Fraud detection is Phase 5 (ML-based). The risk engine is a simple weighted-score system that fills the gap and provides labelled data for the ML model.

#### 3.4.6 🟡 Security Center (User-Facing)

A self-service security dashboard within buyer-app, admin-app, and partner-app.

| Feature | Details |
|---------|---------|
| **Passkey list** | Name, device, created date, last used. Register / revoke. |
| **Active sessions** | Device, OS, browser, IP, last active. Terminate individually. |
| **Trusted devices** | Current + remembered devices. Remove trust. |
| **Login history** | Last 50 logins: timestamp, device, IP, location, success/failure. |
| **Recovery codes** | View remaining (masked). Generate new set (invalidates old). |
| **Account activity** | High-value action log: password change, email change, MFA change. |

**Why now:** Regulatory (CCPA, GDPR) requires data access transparency. User trust requires visibility into account activity.

#### 3.4.7 🟡 Authorization: ABAC + ReBAC

Two-tier authorization model — attribute-based for coarse access, relationship-based for fine-grained per-resource permissions.

| Layer | Engine | Scope | Decision Speed |
|-------|--------|-------|----------------|
| ABAC | OPA / Cedar | Role-based, attribute-based policy (e.g. "admin can read any order in city X") | < 5ms |
| ReBAC | OpenFGA | Relationship-based (e.g. "Manager can edit Picker schedule because Manager.supervises → Facility → employs → Picker") | < 10ms |

**Architecture:**
- API Gateway calls AuthZ sidecar for every guarded request
- ABAC policies stored in OPA bundles, versioned, tested via OPA test framework
- ReBAC relationship tuples stored in OpenFGA (PostgreSQL backend), cached in Redis
- Default deny — every resource type must have an explicit allow policy

**Partner delegation:**
- Partners can delegate admin access to their staff with granular permissions (catalog edit only, no financial)
- Delegation is a ReBAC relationship: Partner → delegates → StaffUser → can_edit → Catalog
- Revocation is a single tuple deletion — immediate

**Why now:** Phase 3 brings supplier-app and ad-platform (third-party access). Phase 4 brings pharmacy (regulated, role-restricted). Build the authZ plane before you need to retrofit it.

#### 3.4.8 🟡 SCIM 2.0 Enterprise Provisioning

Standards-based user provisioning for enterprise partners and B2B customers.

| Feature | Detail |
|---------|--------|
| **Standard** | SCIM 2.0 (RFC 7643/7644) — `/Users`, `/Groups`, `/Schemas` |
| **Direction** | Inbound (IdP → WerOne) for employee/partner accounts |
| **IdP support** | Okta, Entra ID (Azure AD), Google Workspace, OneLogin |
| **Provisioning** | Create, update, deactivate, group membership sync |
| **JIT** | Just-in-time provisioning: auto-create account on first SAML login (no SCIM push needed) |
| **Attribute mapping** | Configurable per IdP: `email → username`, `department → group` |
| **De-provisioning** | IdP deactivation → SCIM DELETE → suspend + revoke all sessions within 5 min |
| **Audit log** | Every provisioning event logged to analytics (who provisioned whom, when) |

**Why now:** Enterprise B2B supply chain (Phase 3.3.3) and ad-platform (Phase 3.3.2) both involve external user management. Manual account creation doesn't scale.

### 3.5 Phase 4 — Scale (12-18 months): AI-Native & Category Expansion

#### 3.5.1 🟡 Agentic Commerce — MCP/UCP/ACP Gateway

**Industry:** MCP under Linux Foundation (Dec 2025), 97M+ SDK downloads. UCP live on Google AI Mode (Mar 2026). ACP pivoted to discovery (Mar 2026). ChatGPT Shopping: 1M+ Shopify merchants live.

**Strategy:**
- Build MCP server for your catalog (read-only: search_products, get_product, get_order_status)
- Data is the moat — structured product feeds, real-time inventory, clean attributes
- Don't build UCP/ACP yourself — use aggregator (Paz.ai, Stellagent) that handles multi-protocol
- When to build: only after catalog has 50K+ SKUs and real-time inventory accuracy >99%

#### 3.5.2 🟡 AI Foundation

Already well-scoped in roadmap:
- AI Gateway Service (centralized LLM access, model routing, semantic caching)
- Semantic Search RRF Fusion (BM25 + Qwen2 embeddings)
- AI Reorder Button (single LLM call, proven retention driver)
- AI Shopping Assistant (7-stage state graph — needs 50K+ orders for eval corpus)

**Correction to roadmap:** Move MCP Consumer Gateway from Phase 5 (2027 H2) to Phase 4 (2027 H1). Not because it's urgent, but because by 2027 every major retailer will have agentic surfaces.

#### 3.5.3 🟡 Pharmacy Delivery

**Industry:** Zepto Pharmacy live Aug 2025. OTC market ₹47K→₹98K Cr by 2030 (13% CAGR). Requires licensed pharmacist, prescription validation, cold chain.

**Caution:** Regulatory complexity is high. AIOCD (chemist lobby) called for ban. State-level licenses differ. Only proceed if compliance budget is secured.

#### 3.5.4 🟡 Micro-Kitchen (10-min Food)

**Industry:** Zepto Cafe ₹1,000 Cr (700% YoY, scaled down Jun 2026), Blinkit Bistro 45 kitchens. Swiggy Snacc shut down (Feb 2026) — not all micro-kitchen models work.

**Recommendation:** Start with restaurant aggregation (Swiggy Bolt model — 45K restaurants, 500 cities). Asset-light, tests demand. Only build owned kitchens after proven demand in a city.

### 3.6 Phase 5 — Defense (18-24 months): Fraud, Robotics, Subscription

> **⚠️ Pulled forward to Phase 2:** Compliance Service (:3034) and EV Fleet Telemetry have moved to Phase 2 due to immediate regulatory deadlines (Karnataka HC Jul 2026, Central Rules May 2026, Haryana EV mandate). See [GIG_WORKER_COMPLIANCE.md](GIG_WORKER_COMPLIANCE.md) and [EV_FLEET_TRANSITION.md](EV_FLEET_TRANSITION.md). This section retained for reference only — no longer in Phase 5 scope.

#### 3.6.1 🟡 Compliance Automation Service (:3034) *(moved to Phase 2 — see above)*

**Regulatory landscape (escalating fast):**
| Regulation | Impact | Cost / Requirement |
|------------|--------|-------------------|
| Karnataka Gig Act | ₹0.50/delivery (2W), 1% on payouts | Budget ₹0.50/order as fee floor |
| Haryana EV mandate | No new ICE in NCR fleets from Jan 2026 | Fleet refresh cycle must begin |
| Delhi EV policy | No ICE 2W from Apr 2028, 30% EV by 2030 | Plan 21-month fleet transition |
| Central Social Security Rules 2026 | 1-2% levy on platform aggregators | Budget as cost |
| FSSAI enforcement | 9 notices to Swiggy Instamart (Jul 2026) | Expiry display, weight accuracy |
| CCPA anti-dark-pattern | Hidden fee ban | Audit all checkout flows |
| AIS 140 VLTD | Vehicle tracking + panic button | Mandatory hardware |

**Build:** Compliance dashboard (admin-app module) tracking all regulatory requirements per state per store.

#### 3.6.2 🟡 EV Fleet Transition Plan *(fleet telemetry in Phase 2, full transition remains Phase 5)*

**Industry:** Haryana mandate effective, Delhi policy effective Jul 2026. EV TCO ₹0.7-1.0/km vs petrol ₹1.5-2.0/km. Battery swap model (SUN Mobility, Battery Smart) better than fixed charging for 2W delivery fleets.

**Build:**
- Fleet telemetry service tracking vehicle type, fuel, mileage
- TCO comparison per city (EV vs CNG vs petrol)
- Charging depot planning tool
- Compliance reporting for Haryana/Delhi transport departments

#### 3.6.3 🟡 Fraud Detection ML (:3023)

**Fraud patterns specific to QC:**
1. **GPS spoofing**: Drivers using mock GPS apps to fake delivery location
2. **Delivery rings**: Single operator, 5-10 accounts via app cloners
3. **Inventory theft**: Picker-rider collusion (scan substitutes as OOS, keep original)
4. **Promo abuse**: Bots accepting orders, fake accounts for sign-up bonuses

**Architecture (4-layer):**
- Layer 1 — Device integrity: SHIELD/Incognia SDK on delivery-app (detect GPS spoofers, emulators, jailbroken devices)
- Layer 2 — Behavioral: Time-series anomaly on delivery times
- Layer 3 — Network: Graph-based fraud ring detection (who delivers to whom, device overlap)
- Layer 4 — Inventory: Cycle count discrepancy + picker performance correlation

**Target:** <1% fraud loss rate (industry benchmark for mature platforms).

#### 3.6.4 🟡 Dark Store Energy & Sustainability

**Industry:** EMO Energy's NEXO deployed in 200+ dark stores for Blinkit/Zepto. 25% energy savings, 40% cost reduction. Cooling-as-a-Service (Tan90 Thermal) de-risks cold-chain for Tier-2.

**Build when reaching 10+ stores.**

#### 3.6.5 🟡 Subscriptions & Loyalty (:3030)

**Lower priority than documented.** Market evidence:
- Zepto tried 3 subscription models (Pass ₹149-299 → Daily ₹1 → Club ₹99). Killed 2. Pass reached 4M subscribers, discontinued.
- Blinkit (44-46% market share) has NO subscription and leads the market.
- "Subscriptions failed to anchor loyalty in quick commerce" — industry consensus.
- GrabUnlimited works in SEA because it bundles food + grocery + mobility. Single-app QC subscriptions have weaker economics.

**If built:**
- Cashback/rewards (Z-Coins) > free delivery discounting
- Cross-ecosystem bundling (food + grocery + B2B) > single-app
- Invite-only exclusivity (Zepto Club pattern) > blanket offer
- Target retention improvement, not primary revenue

#### 3.6.6 🟡 Dark Store Robotics (AMR/ASRS)

**When:** ≥10 stores AND ≥300 orders/day per store. Below that, manual picking + layout optimization is more cost-effective.

**Automation tiers:**
| Tier | Threshold | Picks/hr | Payback |
|------|-----------|----------|---------|
| Manual + layout | <300 orders/day | 80-100 | Baseline |
| AMR-assisted | 300-800 orders/day | 120-150 | 18-24 months |
| Full ASRS (AutoStore) | 800-1,000+ orders/day | 200-400 | 3-5 years |

---

## 4. Apps to ADD / REMOVE / RENAME

### 4.1 ADD (Priority Order)

| # | App/Service | Phase | Why |
|---|-------------|-------|-----|
| 1 | **`supplier-app`** | Phase 3 | B2B supply chain needs mobile supplier tools. Hyperpure is a $2B+ business — WerOne should match. |
| 2 | **`ad-platform`** | Phase 3 | Build seat at 100K+ orders/month. ₹4,900 Cr market. |
| 3 | **`compliance-service`** | **Phase 2** | Regulatory risk is existential. Karnataka HC order (Jul 2026) and Central Rules (May 2026) make this Phase 2, not Phase 5. Build compliance counters from day 1; dedicated service in Phase 2. See [GIG_WORKER_COMPLIANCE.md](GIG_WORKER_COMPLIANCE.md). |
| 4 | **`pharmacy-service`** | Phase 4 | High-margin, high-frequency — but requires regulatory budget. |
| 5 | **`rider-onboarding-app`** | Phase 2 | Dedicated app for rider KYC, document upload, liveness detection, training. Kept separate from delivery-app to keep the mission-critical delivery surface lean. Blinkit "Captain" pattern. |
| 6 | **`micro-kitchen-service`** | Phase 4 | Start with restaurant aggregation, not owned kitchens. |
| 6 | **`subscription-service`** | Phase 5 | Low priority — Blinkit leads without one. Only build with cross-ecosystem bundling. |
| 7 | **`ondc-gateway`** | Phase 5+ | LOWEST priority. Only 22% of registered sellers are active. Regulatory checkbox, not revenue. |

### 4.2 ADD (New This Round — App Features)

| # | Feature | App | Phase | Why |
|---|---------|-----|-------|-----|
| 1 | **BNPL/Pay Later** | buyer-app | Phase 4 | LazyPay/Simpl/ZestMoney at checkout for orders >₹499. Zepto Pay Later drives 12% of orders. Grab Cash Loan is #2 fintech product. Increases AOV +20-30%. |
| 2 | **Fleet Ops Console** | admin-app | Phase 2 | Dedicated Eagle Eye Pro view for dispatch supervisors. Dual-monitor layout, batch rider ops, historical playback. Split from dispatch override to prevent accidental writes. |
| 3 | **Rider Economics & Retention** | delivery-app | Phase 2 | Last-order-near-home routing, transparent earnings projection, earnings floor guarantee, fatigue management, peer benchmarking. Addresses 35% annual rider churn. |
| 4 | **Restaurant Food Marketplace** | buyer-app + new | Phase 7 | Swiggy/Zomato equivalent. Separate business line (food vs q-commerce). Requires dedicated rider pool, restaurant supply acquisition, food-specific SLAs. Decision gate at Phase 5. |

### 4.3 REMOVE

- **`dark-store-app`** — Deprecated. Archived. Functionality split into `picker-packer-app` + `kitchen-app`.

### 4.4 RENAME

- **`restaurant-partner-app`** → **`partner-app`** (serves all partner types: restaurant, dark_store, qcom_dark_store, kirana)

---

## 5. App Ecosystem Architecture Analysis

### 5.0 Multi-App vs Super-App Strategy

**WerOne's architecture: 11 separate apps (multi-app) vs Meituan/Grab/GoTo (super-app).**

This is a deliberate choice based on stage and context:

| Dimension | Multi-App (WerOne) | Super-App (Meituan/Grab) |
|-----------|-------------------|-------------------------|
| **Stage** | Startup (zero code) | Mature (100M+ users) |
| **Complexity** | Each app is simple, single-purpose | Monolithic codebase, complex routing |
| **Time-to-ship** | Fast — each app ships independently | Slow — coordination across teams |
| **Distribution** | 7 mobile apps → harder to discover | 1 app → max distribution |
| **Cross-sell** | No — each app is its own surface | Yes — food → grocery → fintech → travel |
| **India precedent** | Blinkit (1 app), Zepto (1 app) | — |
| **Recommendation** | ✓ Correct for WerOne's stage | Future consideration at 1M+ MAU |

**Key insight:** The multi-app architecture is correct for a startup. Don't converge into a super-app until you have:
- 1M+ monthly active users across multiple services
- Cross-service data to power recommendations (e.g. "You order groceries → try food delivery")
- Team size large enough for concurrent app development without bottlenecks

### 5.1 App Ecosystem Gaps & Overlaps (Resolved This Round)

| Gap | Resolution | Doc |
|-----|-----------|-----|
| No rider KYC/onboarding app | Created `rider-onboarding-app` (Phase 2) | docs/apps/rider-onboarding-app.md |
| No dedicated dispatch supervisor view | Added Fleet Ops Console to `admin-app` | docs/apps/admin-app.md |
| No BNPL/pay-later at checkout | Added BNPL to `buyer-app` (Phase 4) | docs/apps/buyer-app.md |
| No rider retention economics | Added rider economics + retention to `delivery-app` | docs/apps/delivery-app.md |
| No restaurant food delivery | Added as Phase 7 (2028+) | docs/ROADMAP.md, docs/PRD.md |
| PRD only listed 5 of 10 roles | Expanded to all 10 actors | docs/PRD.md |
| `dark-store-app` still in working tree | Archived to docs/archive/ | — |

### 5.2 Operational Risk: Rider Economics & Retention

**The #1 unaddressed risk in q-commerce ops:**

| Risk Factor | Data Point | Source |
|------------|-----------|--------|
| Annual rider churn | 35% | Industry (Round 5 research) |
| Rider oversupply | Earnings declining due to excess rider onboarding | Reddit r/zepto, r/instamart |
| Blinkit rider churn | 35% annual | Industry reports |
| Karnataka welfare fee | ₹0.50/delivery adds to cost burden | Karnataka Gig Act |
| Fatigue-related accidents | QC accident rate 2.3x food delivery | IRDAI |

**Build the rider retention surface before scaling the fleet.** The rider economics features in delivery-app.md Phase 2
are table-stakes for fleet stability at scale.

### 5.3 Dispatch AI as Proprietary Moat

The dispatch engine is the single most defensible piece of IP in q-commerce:

| Platform | Dispatch IP | Result |
|----------|------------|--------|
| Blinkit | S2 geometry + polygon mesh + slot intelligence + "Arriving Soon" | 98.5% auto-allocation |
| Zepto | ML surge detection + real-time rider rebalancing | Sub-60s assignment |
| Shipy/AI | Agent-driven dispatch, SLA pricing as product | Used by enterprise |
| **WerOne** | Needs to build this | Plan V1 simple, V2 scoring, V3 agentic |

**Key principle:** Start with nearest-rider (Phase 1), add scoring (Phase 2), add continuous re-optimization (Phase 3),
and aim for fully autonomous dispatch by Phase 4. At scale, human dispatch above 5K orders/hr/city is a scaling tax.

### 5.4 Critical Architectural Decisions (Not in Current ADRs)

### 5.1 Private Label Data Model
```
PrivateLabelBrand { id, name, category, manufacturer, contractManufacturerId }
PrivateLabelSKU { id, brandId, sku, costPrice, mrp, margin%, status }
```
Track margin contribution per SKU separately from third-party commission.

### 5.2 Dark Store Layout Optimization
Build a pick-path optimization engine:
- Velocity-based SKU placement (Pareto: 80% orders from 30% SKUs)
- Fishbone/diagonal aisle layout for new stores
- Picker heat mapping (Blinkit reduced pick time 90s→55s)
- Batch collision detection (two pickers in same zone → auto-suggest alternate)
- Target: <90s pick-pack cycle per order

### 5.3 Fraud Detection — Build the counters NOW
Even in MVP, build the telemetry hooks:
- GPS coordinates at order accept → pickup → delivery (3 checkpoints)
- Device fingerprint on delivery-app install
- Time-series of delivery times per rider
- Inventory cycle count discrepancy tracking
- These cost nothing in MVP but enable ML later

### 5.4 Dispatch — Start Simple, Plan for Agentic
- MVP: Nearest-rider, first-fit assignment
- Phase 2: Scoring engine (distance, ETA, rating, load)
- Phase 3: Agent-driven dispatch with continuous re-optimization
- At scale: Human dispatch above 5K orders/hr/city is a scaling tax — automate

### 5.5 Multi-City Config — Build EARLY
Externalize per-city config from day 1:
```
config/{city}/{storeType}/{parameter}
  deliveryFee: { minOrder, baseFee, perKmFee, surgeMultiplier }
  hours: { open, close, peakStart, peakEnd }
  slas: { pickup: 120s, delivery: 600s }
  fleet: { allowedVehicleTypes, minEVPercent }
  compliance: { gigWelfareFee, fssaiRequired }
```

### 5.6 B2B Supply Chain — Share Dispatch Infrastructure
Hyperpure's key insight: B2B and QC share the same last-mile network. Different priority queues, different SLA pricing, but same riders. Build the dispatch service to support both from day 1.

---

## 6. Updated App Matrix (Build Order)

| App | Platform | Phase | Actor | Priority |
|-----|----------|-------|-------|----------|
| `buyer-app` | Mobile | 1 | Buyer | 🔴 Core |
| `delivery-app` | Mobile | 1 | Rider | 🔴 Core |
| `picker-packer-app` | Mobile | 1 | Picker, Packer | 🔴 Core |
| `monolith` (8 modules) | Service | 1 | System | 🔴 Core |
| `api-gateway` | Service | 1 | System | 🔴 Core |
| `partner-app` (rename) | Mobile | 2 | Partner | 🟡 Foundation |
| `kitchen-app` | Web | 2 | Chef | 🟡 Foundation |
| `admin-app` | Web | 2 | Admin | 🟡 Foundation |
| **Fleet Ops Console** | admin-app module | 2 | Dispatch Supervisor | 🟡 Foundation |
| `manager-app` | Web | 2 | Manager | 🟡 Foundation |
| `support-agent-app` | Web | 2 | Agent | 🟡 Foundation |
| **`rider-onboarding-app`** | Mobile | 2 | Prospective Rider | 🟡 Foundation |
| **Rider Economics & Retention** | delivery-app features | 2 | Rider | 🟡 Foundation |
| `catalog-service` (extracted) | Service | 2 | System | 🟡 Foundation |
| `search-service` (extracted) | Service | 2 | System | 🟡 Foundation |
| `analytics` (extracted) | Service | 2 | System | 🟡 Foundation |
| `notification` (extracted) | Service | 2 | System | 🟡 Foundation |
| `user-service` (extracted) | Service | 2 | System | 🟡 Foundation |
| **Private labels** | Feature | 3 | Platform | 🔴 Critical |
| **`ad-platform`** | Service+Web | 3 | Brand | 🟡 Growth |
| **`supplier-app`** | Mobile | 3 | Supplier | 🟡 Growth |
| `delivery-matching` | Service | 3 | System | 🟡 Growth |
| AI Gateway + Search | Service | 4 | System | 🟡 Scale |
| MCP Consumer Gateway | Service | 4 | System | 🟡 Scale |
| **BNPL/Pay Later** | buyer-app feature | 4 | Buyer | 🟡 Scale |
| **`pharmacy-service`** | Service | 4 | System | 🟡 Scale |
| **`micro-kitchen-service`** | Service | 4 | System | 🟡 Scale |
| **`compliance-service`** | Service | **2** | System | 🔴 Core (pulled forward — regulatory deadlines) |
| **Returns Module** | monolith module | 2 | Buyer/Support | 🟡 Foundation |
| **Fleet Telemetry** | admin-app module | 2 | Admin/Ops | 🟡 Foundation |
| **Add After Checkout** | buyer-app feature | 2 | Buyer | 🟡 Foundation |
| **Multi-City Config** | Config service | 2 | System | 🟡 Foundation |
| **Dark Store Site Selection** | Analytics module | 3 | Manager/Admin | 🟡 Growth |
| EV Fleet Transition | Initiative | 5 | Ops | 🟡 Defense |
| Fraud Detection ML | Service | 5 | System | 🟡 Defense |
| **`subscription-service`** | Service | 5 | Platform | 🟢 Nice-to-have |
| Dark Store Robotics | Service | 5 | Ops | 🟢 Nice-to-have |
| **`ondc-gateway`** | Service | 5+ | System | ⚪ Low |
| **Restaurant Food Marketplace** | buyer-app + services | 7 (2028+) | Buyer | ⚪ Low (future) |
| `dark-store-app` | — | ❌ | — | Immediate (archived) |

---

## 7. Revenue Impact Estimates (Maturity-Adjusted)

| Initiative | Est. Revenue | Timeline | Risk | Key Dependency |
|-----------|-------------|----------|------|----------------|
| Private labels | 25-40% margin vs 9% third-party | 6-12 months after MVP | Low | Contract manufacturing |
| Retail Media | 3-5% of GMV | 6-9 months after 100K orders/mo | Low | Order volume |
| B2B Supply Chain | 15-25% margin on B2B sales | 12-18 months after MVP | Medium | Supplier onboarding |
| Pharmacy | 8-12% margin, AOV ₹800-₹1,200 | 12-18 months | High | Regulatory licenses |
| Micro-Kitchen | 15-20% margin, AOV ₹200-₹350 | 6-12 months | Medium | Model choice |
| Agentic Commerce | Defensive (prevents channel loss) | 12-18 months | Low | Catalog maturity |
| Subscriptions | ₹5-15/user/yr net | 12-18 months after scale | Medium | Blinkit proves optional |
| ONDC | Negligible direct revenue | 24+ months | High | Only 22% seller activation |

---

## 8. What to REMOVE from the Current Roadmap

| Roadmap Item | Recommendation | Rationale |
|-------------|---------------|-----------|
| ONDC Integration | Defer to Phase 5+ | Only 22% of sellers active. Regulatory checkbox, not revenue. |
| Social Listening | Defer to Phase 5+ | Lowest ROI feature. Don't build until you have brand equity to protect. |
| Dark Store Robotics | Defer to Phase 5 | AMR payback is 18-24 months. Below 10 stores doesn't justify the complexity. |
| Compliance Service | **Pull forward to Phase 2** | Karnataka HC order (Jul 2026) and Central Rules (May 2026) make this urgent. Build compliance counters from Day 1; dedicated service in Phase 2. |
| EV Fleet Transition | **Begin in Phase 2 (telemetry), full in Phase 5** | Haryana mandate is already effective. Fleet telemetry must track vehicle type from Day 1. Full transition and EV-only fleet by Apr 2028. |
| Agentic Experimentation | Defer to Phase 5 | 7-agent LLM pipeline requires mature experimentation platform. Build basics first. |
| Premium Gourmet | Keep but deprioritize | Validate with standard catalog first. Gourmet is a luxury, not a necessity. |
| Voice Commerce | **Pull forward to Phase 2** | Competitors (Meesho Vaani, Swiggy+Sarvam, DoorDash) all shipped voice. Window closing. |

---

## 9. Sources & References

- Equirus Report (Jul 2026): India QC ₹1.08L Cr, 40% YoY, 5,026 dark stores
- Bernstein (Jul 2026): 6,650+ dark stores, Blinkit 2,511, pin code overlap 44%
- Datum Intelligence: QC ad revenue ₹4,900 Cr FY26
- Zepto UDRHP: ₹59.40 loss/order, 1,139 stores, 47.97M transacting users
- Instamart private labels: 25% mix, Noice 200→350 SKUs, 40-60% margins
- Blinkit pick time: 55s avg (layout optimization, 90s baseline)
- Zomato Hyperpure: ₹1,840 Cr/qtr, 93% YoY, 62% non-restaurant
- Stripe/Google/NRF 2026: MCP/UCP/ACP convergence
- ONDC: 167K active of 760K registered (22%)
- Karnataka Gig Act: ₹0.50/delivery (2W), 1% on payouts, High Court refused stay Jul 3, 2026
- Haryana Aggregator Rules: EV mandate, 20% commission cap, ₹50L security deposit
- Delhi EV Policy 2026: No ICE 2W from Apr 2028
- Central Social Security Rules 2026: 1-2% welfare levy
- EMO Energy: NEXO in 200+ dark stores, 25% energy savings, 40% cost reduction
- SARIMA-XGBoost: 14.1% MAPE at 85ms inference (IRJEMS 2026, 1.2M orders, 180 stores)
- Blinkit Gourmet: 5 dedicated dark stores, 20-30% price premium
- Zepto Select/Club: Premium grocery + ₹99/mo invite-only membership
- Shipsy: Agent-driven dispatch, SLA pricing as product
- Zepto Cafe: ₹1,000 Cr revenue, 700% YoY (scaled down Jun 2026)
- FSSAI: 9 notices to Swiggy Instamart (Jul 2026)
- Porter case (Bengaluru 2024): ₹90L GPS spoofing fraud ring
- Raj, Das & Sawik (2026): MILP for dark store resilient portfolio optimization
- Meller & Gue (2009): Fishbone layout reduces travel distance ~20%
- EY-Parthenon: OTC market ₹47K→₹98K Cr by 2030, 13% CAGR
- Zepto Pay Later: 15-day interest-free BNPL, up to ₹10K credit (Mar 2026)
- Zepto Real Lens: Daily timestamped produce photos (Mar 2026)
- Zepto Add After Checkout: Post-payment item addition (Mar 2026)
- Social Security (Central) Rules 2026: 90/120-day threshold, real-time worker registration
- Swiggy MCP Integration: First QC platform globally (Jan 2026)
- Microsoft Dynamics 365 Commerce MCP Server (NRF 2026)
- Shipsy: Agent-driven dispatch, autonomous routing for QC (2026)
- SUN Mobility / Battery Smart: EV battery swap for delivery fleets (TCO data)
- EMO Energy NEXO: 25% energy savings, 40% cost reduction (200+ dark stores)
- Swiggy IVM + RQC: 40K claims/day, 98.5% accuracy visual AI (2026)
