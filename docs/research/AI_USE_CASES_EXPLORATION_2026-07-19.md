# AI Use Cases — Exploration for WerOne

**Last updated:** 2026-07-19
**Rounds:** R1 — project docs + industry research; R2 — deep-dive web + case studies (Cognitute, Shipsy, McKinsey, NIQ, Zepto IPO filings)

---

## Executive Summary

**Three priority changes from R2:**
- **Retail Media / Ad Platform** → **P1** (Zepto Atom ₹1,636 Cr FY26, 151% YoY, margins 60-70%)
- **AI Image Forensics for Returns** → **P1 confirmed urgent** ($100B+ annual returns fraud, Clarity AI 3.2s X-ray+CV)
- **MCP Consumer Gateway** → **P1 confirmed direction** (Shopify, Salesforce, WooCommerce all shipping MCP servers)

**Top new ideas from R2:**
- AI Voice Agent for WISMO + Returns (41% of brands deploying, 75-day payback)
- Predictive Rider Pre-Positioning (directly protects 10-min SLA)
- Autonomous CX Agent (CX cost in q-commerce: 6-9% of order value at scale)

**Key "things the plan gets right" (re-validated):** AI Gateway first, semantic search RRF in Phase 2.5, deterministic subs before LLM V2, defer full Shopping Assistant to Phase 5, custom AI Gateway over Vercel lock-in.

---

## How to Read This

**Tags:** **Planned** (already in project docs), **New** (not in current plan), **Expand** (exists but scope could grow)

**Priorities:**
- **P0** — Phase 2.5 AI Foundation (now): high impact, low complexity, infrastructure prerequisite
- **P1** — Phase 3-4: proven industry ROI, moderate complexity
- **P2** — Phase 5+: differentiating, higher complexity, needs data volume

**Industry Context** boxes after each domain show strategic data points from R2 case studies.

---

## Domain 1 — Buyer-Facing: Discovery & Shopping

| # | Idea | Tag | Pri | Ref | Effort |
|---|------|-----|-----|-----|--------|
| 1 | **AI Gateway** (centralized LLM routing, caching, cost tracking) | Planned | P0 | Vercel AI Gateway, Portkey | ~1 wk |
| 2 | **Semantic Search RRF** (BM25 + Qwen2 vector hybrid) | Planned | P0 | Swiggy Neural Search, Zepto QCL | 3 d |
| 3 | **AI Reorder Button** (1-tap reorder via LLM) | Planned | P0 | Blinkit Reorder, Zomato Order Again | 2 d |
| 4 | **AI Shopping Assistant** (7-stage state graph) | Planned | P2 | Uber Eats Cart Assistant | 4 wk |
| 5 | **Conversational Search** (NL→structured params) | Expand | P1 | Swiggy "show me healthy lunch" | 1 wk |
| 6 | **Cart Completion / Smart Reminders** | New | P1 | Instamart Smart Cart Engine (Gemini 2.0 Flash) | 1 wk |
| 7 | **AI "What's for Dinner?"** (occasion bundles) | New | P2 | Zepto Party Pack, Blinkit combos | 2 wk |
| 8 | **Personalized Home Screen** (LLM reranking) | New | P1 | Zepto MoE ranking, Instamart personalization | 2 wk |
| 9 | **AI Voice Shopping Agent** (order via voice call) | New | P2 | Vercel AI SDK v7 realtime voice (experimental) | 2-3 wk |

### Detail

**Conversational Search (#5):** LLM classifies "healthy breakfast under ₹200" → `{category: breakfast, health_filter: true, max_price: 20000}`. Falls back to Typesense keyword on LLM timeout. Reuses AI Gateway + existing search infra. Highest-ROI AI feature missing from the plan.

**Voice Shopping Agent (#9):** 57% consumers still prefer voice for support, 65% of inbound interactions are voice (CloudTalk 2026). For q-commerce orders placed while multitasking (cooking, commuting), voice ordering could differentiate. Start with outbound WISMO calls, expand to inbound ordering.

### Industry Context

- **Zepto (FY26):** 47.97M annual transacting users, 64 Cr orders. User starts in 2-3 categories, reaches 18+ categories within 2 years. Data depth = personalization moat.
- **McKinsey:** Agentic commerce has 6 levels of automation. Most q-commerce buyers at Level 1-2 today (rules-based convenience). WerOne's Shopping Assistant targets Level 3 (supervised execution).

---

## Domain 2 — Operations: Picking, Inventory, Logistics

| # | Idea | Tag | Pri | Ref | Effort |
|---|------|-----|-----|-----|--------|
| 10 | **Smart Substitutions V1** (cosine+price+brand) | Planned | P1 | ADR-021 formula | 3 d |
| 11 | **LLM-Enhanced Subs V2** (dietary/meal reasoning) | Planned | P2 | LLM on V1 candidates, needs 10K+ acceptance rows | 1 wk |
| 12 | **Picker Route Optimization** (TSP over shelf coords) | New | P1 | Shipsy: ambient→chilled→frozen, Zepto <76s pick-to-pack | 1 wk |
| 13 | **AI Picker Error Detection** (vision-based) | New | P2 | AIVID, OmniEye CCTV | 3-4 wk |
| 14 | **Demand Forecasting** (ARIMA/Prophet/LSTM ensemble) | Partial | P1 | Zepto: 88% accuracy, 46,623 SKUs × 1,139 stores | 2 wk |
| 15 | **Expiry Date CV** (vision at pack station) | Planned | P1 | Zepto-OmniEye 99.9% | ₹1-3L HW |
| 16 | **Replenishment Auto-Pilot** (ML-triggered reorder) | Expand | P2 | Swiggy Instamart demand alerts | 2 wk |
| 17 | **ETA Engine — ML Weighted Ensemble** | Partial | P1 | DoorDash ±3min 85% | 2 wk |
| 18 | **Predictive Rider Pre-Positioning** | New | P1 | Shipsy Astra: 5-min window pre-positioning at counter | 2 wk |
| 19 | **Micro-Cluster Order Batching** (geo batch routing) | New | P2 | Shipsy: 2-4 orders per dispatch, no individual SLA extension | 1 wk |
| 20 | **Dark Store Location AI** (demand heatmap site selection) | New | P2 | Zepto: 1,139 stores placed by AI | 2 wk |

### Detail

**Picker Route Optimization (#12):** Reorder picklist by store layout proximity, not cart order. Milk+chocolate+bread → bread aisle→dairy→sweets. Fishbone layout reduces walk distance 20%. Pure TSP over shelf coords, no ML needed.

**Predictive Rider Pre-Positioning (#18):** Forecast order arrival in 5-min windows (history + app activity + promos). Rider at counter when pack completes. Each minute of rider arrival delay = 1 min of 10-min SLA lost. Budget: 5.5 min store-side, 5 min rider delivery.

### Industry Context

- **Shipsy 6-min store clock:** Order→pick start (30s), pick (2:30), QC+pack (1min), handoff (1min), dispatch (30s). Four mechanisms: pick-path optimization, predictive rider pre-positioning, auto-substitutions, micro-cluster batching.
- **Zepto unit economics:** EBITDA loss/order improved from ₹142.68 (Q4 FY25) to ₹59.40 (Q4 FY26) — 58% improvement, driven by demand forecasting + routing + dark store density compounding.
- **Blinkit scale:** 1,816 dark stores (Q2 FY26), target 3,000 by Mar 2027. First Indian q-commerce operator to cross contribution-margin break-even at scale (+1.4% adj EBITDA margin, Q3 FY26).

---

## Domain 3 — Fraud & Safety

| # | Idea | Tag | Pri | Ref | Effort |
|---|------|-----|-----|-----|--------|
| 21 | **Tier 1 Rules Engine** (velocity, geo, temporal, amount) | Planned | P1 | Industry standard | Sub-50ms |
| 22 | **Tier 2 ML Ensemble** (XGBoost + Isolation Forest + LSTM) | Planned | P2 | 47 features | 2 wk |
| 23 | **Tier 3 LLM Reasoner** (GPS spoofing, ATO, payment fraud) | Planned | P2 | Qwen2 7B advisory | 1 wk |
| 24 | **AI Image Forensics for Return Claims** | New | **P1** | Clarity AI 3.2s X-ray+CV, ReturnPro, Ravelin 2026 | 2 wk |
| 25 | **Delivery Impersonation Detection** (facial+liveness) | New | P2 | SecureVisage | 3 wk |
| 26 | **Multi-Account Promo Abuse Detection** (graph-based) | New | P1 | Device fingerprinting + shared IP | 1 wk |
| 27 | **Coordinated Substitution Abuse** (claim-to-order ratio) | New | P2 | ML on substitution_acceptance table | 1 wk |
| 28 | **Fake Delivery Proof Detection** (CV + EXIF + geo) | New | P2 | Locus proof-of-delivery | 2 wk |
| 29 | **POS Exception Anomaly Detection** (refund voids, overrides) | New | P2 | Forasoft NRF 2026 — $112.1B annual shrink | 1 wk |

### Detail

**AI Image Forensics (#24) — Urgent:** ~10% of all returns fraudulent (NRF). 65% of consumers say GenAI makes faking refund claims easier (Ravelin 2026). Clarity AI: 3.2-second verification using X-ray + computer vision. ReturnPro partnership validates approach. Must ship with Phase 2 returns module, not deferred.

### Industry Context

- **Returns fraud crisis:** $100B+ annual cost. Organized crime networks charging fees to conduct fraudulent returns (Amazon has dedicated anti-ORC team).
- **POS exception reporting** (Forasoft): refund voids, no-sales, manual price overrides = highest-ROI fraud check needing no cameras. Self-checkout loses ~16x more than staffed lanes.
- **AI fraud prevention market:** $36.95B in 2026, projected $102.12B by 2033 (15.47% CAGR).

---

## Domain 4 — Support & CX

| # | Idea | Tag | Pri | Ref | Effort |
|---|------|-----|-----|-----|--------|
| 30 | **AI Reply Suggestions for Support Agents** | New | P1 | Swiggy 70% chatbot deflection, 30-50% handle time reduction | 2 wk |
| 31 | **Order Issue Classification** (ticket categorization) | New | P1 | LLM classification → faster routing | 3 d |
| 32 | **Proactive Delay Notification** (SLA breach prediction) | New | P2 | Shipsy Clara: 90s-from-breach notification | 2 wk |
| 33 | **AI "Where Is My Order?" Self-Service** | New | P2 | LLM + order state machine | 1 wk |
| 34 | **AI Voice Agent for WISMO + Returns** | New | **P1** | 41% of brands deploying (up from 9% in 2024), 75-day payback | 2 wk |
| 35 | **Autonomous CX Agent** (hybrid AI-first + human escalation) | New | P2 | Shipsy Clara pattern: delay, substitution consent, WISMO | 2-3 wk |

### Detail

**AI Voice Agent (#34) — P1:** Phone is #1 channel for complex returns, fraud disputes, and high-AOV support (My AI Frontdesk 2026). 41% of retail brands deployed AI voice in 2026 (up from 9% in 2024). Average payback: 75 days. Voice agents deflect 30-50% of routine calls.

**Autonomous CX Agent (#35):** Two-layer pattern: (1) autonomous AI handles 90s-from-SLA-breach notifications, substitution consent, WISMO queries; (2) human escalation for edge cases. CX cost in q-commerce reaches 6-9% of order value at scale without AI-native handling.

---

## Domain 5 — Pricing & Monetization

| # | Idea | Tag | Pri | Ref | Effort |
|---|------|-----|-----|-----|--------|
| 36 | **Dynamic Surge Pricing** (demand-based delivery fee) | Partial | P2 | Swiggy monsoon surge 10-20% | 3 wk |
| 37 | **Promo Optimization** (ML discount depth) | New | P2 | Elasticity models per micro-market | 2 wk |
| 38 | **Retail Media / Ad Platform — AI Targeting** | New | **P1** | Zepto Atom ₹1,636 Cr FY26 (151% YoY), 60-70% margins | 3 wk |
| 39 | **SKU Rationalization AI** (shelf space per product) | New | P2 | Continuous testing per micro-market | 2 wk |
| 40 | **Zepto-GPT style NLP B2B Analytics** | New | P2 | Natural language queries on transaction data | 2 wk |

### Detail

**Retail Media (#38) — P2→P1:** Zepto Atom generated ₹1,636 Cr in FY26, nearly equalling India's entire traditional consumer analytics market (₹1,000 Cr). Retail media margins: 60-70% vs 5-10% for merchandise. Global RMN market ~$180B (Skai 2026). Brands on q-commerce get 5-8x RoAS (Redseer). 52% of advertisers shifting from open web DSPs to retail media DSPs. Pull to Phase 3.

### Industry Context

- **Zepto Atom features:** PIN-code-level market share, minute-by-minute sales tracking, full-funnel purchase behavior, Zepto GPT (NLP analytics assistant). 2,468 brand partners spending in FY26.
- **Zepto ad revenue:** ₹1,636 Cr (151% YoY). Fastest-growing P&L line. Scales with GMV without proportionate cost increase.
- **Zepto IPO:** ₹8,010 Cr fresh issue. FY26 revenue ₹22,623 Cr (doubled YoY). Net loss ₹5,905 Cr (26% YoY increase).

---

## Domain 6 — Partner & Ecosystem

| # | Idea | Tag | Pri | Ref | Effort |
|---|------|-----|-----|-----|--------|
| 41 | **MCP Consumer Gateway** (AI agent shopping API) | Planned | **P1** | Shopify (4 servers), Salesforce MCP, WooCommerce — MCP is new commerce standard | 3 wk |
| 42 | **Partner Demand Insights AI** (stock recommendations) | New | P2 | Zepto Atom/Zepto GPT | 2 wk |
| 43 | **Social Listening Agent** | Planned | Deferred | Reddit-ai-kit | 1 wk |
| 44 | **Agentic Experimentation Pipeline** (7-agent A/B gen) | Planned | P2 | Signal→Content pipeline | 3 wk |

### Detail

**MCP Consumer Gateway (#41):** MCP has become the backbone of "agentic commerce" in 2026. Shopify ships 4 official MCP servers (Storefront, Customer Account, Checkout, Dev). Salesforce B2C Commerce MCP Shopper Service supports Google A2A + MCP. MCP marketplaces are "the new storefronts for AI agents" (Vistoya 2026). 84% of commerce media leaders would invest in AI-generated answers (Koddi 2026). Build for both MCP and A2A protocols. Phase 3 priority.

---

## Domain 7 — Cross-Cutting Infrastructure

| # | Idea | Tag | Pri | Ref | Effort |
|---|------|-----|-----|-----|--------|
| 45 | **Langfuse/OpenSearch Observability** for LLM calls | Planned | P0 | Existing OpenSearch | 2 d |
| 46 | **Semantic Cache** (Redis cosine > 0.95) | Planned | P0 | AI Gateway component | 1 d |
| 47 | **Fallback Chain** (cloud→Ollama→cache→deterministic) | Planned | P0 | AI Gateway design | 1 d |
| 48 | **LLM-as-Judge Eval Pipeline** (offline quality eval) | Expand | P1 | ADR-021 mentions | 1 wk |
| 49 | **Synthetic Data Generation** (test + fraud training data) | New | P2 | LLM generates order+fraud scenarios | 1 wk |
| 50 | **Touchmark-style Quality-Based LLM Pricing** (monitor) | New | P3 | YC S26 — prices AI by output quality | Watch |

### Industry Context

- **Pango.ai (YC S26):** "Agentic OS for e-commerce logistics" — automates delivery, tracking, returns, transport, customer support. YC-backed. Validates WerOne's AI integration scope.
- **Design all APIs for machine-readability** from day one. Agentic commerce means AI agents query catalog, cart, checkout. Every API should return structured JSON-LD/schema.org.

---

## Consolidated Priority Summary

### New Ideas from R2 (not in R1):

| Idea | Pri | Why |
|------|-----|-----|
| AI Voice Agent for WISMO + Returns (#34) | P1 | Voice is #1 for complex returns. 41% of brands deploying. 75-day payback. CX cost 6-9% of order value. |
| Predictive Rider Pre-Positioning (#18) | P1 | Directly protects 10-min SLA. Shipsy Astra pattern. |
| Autonomous CX Agent (#35) | P2 | Proactive SLA notification, substitution consent, WISMO — all autonomous. |
| Micro-Cluster Order Batching (#19) | P2 | Rider utilization + cost/delivery improvement. |
| Dark Store Location AI (#20) | P2 | Expansion planning for Phase 3. |
| POS Exception Anomaly Detection (#29) | P2 | $112.1B annual shrink. No-camera fraud detection. |
| NLP B2B Analytics (#40) | P2 | Upsell for retail media platform (Zepto GPT pattern). |
| AI Voice Shopping Agent (#9) | P2 | Differentiator for multitasking buyers. |
| Touchmark-style LLM Pricing (#50) | P3 | Monitor — early-stage cost optimization. |

### Priority Changes from R1:

| Idea | From | To | Why |
|------|------|----|-----|
| Retail Media / Ad Platform (#38) | P2 | **P1** | Zepto Atom ₹1,636 Cr (151% YoY). 60-70% margins. Pull to Phase 3. |
| AI Image Forensics (#24) | P1 | **P1 confirmed** | $100B+ returns fraud. Clarity AI 3.2s verification. GenAI fraud rising (65% consumers). |
| MCP Consumer Gateway (#41) | P1 | **P1 confirmed** | Shopify, Salesforce, WooCommerce all shipping MCP servers. |

### Plan Validated (things the plan gets right):
- AI Gateway first (no LiteLLM, no Vercel AI Gateway — custom)
- Semantic search RRF in Phase 2.5
- Deterministic substitutions V1 before LLM V2
- Defer full Shopping Assistant to Phase 5 (needs 50K+ orders)
- MCP Consumer Gateway direction confirmed by industry

---

## Sources

**Project docs:** PRD.md, ROADMAP.md, ai-integration-plan.md, FRAUD_DETECTION.md, REVERSE_LOGISTICS.md, INVENTORY_SYSTEM.md, SEARCH_ARCHITECTURE.md, adr/021-ai-shopping-assistant.md, ADR-019

**Industry case studies:** Digiscoop (Jun 2026), Cognitute Zepto case study (Jul 2026, with FY26 DRHP data), Shipsy dark store dispatch (Jan 2026), Blinkit dark store model (Cognitute 2026)

**Agentic commerce research:** McKinsey QuantumBlack (Jan 2026), NIQ (Jun 2026), Koddi State of Agentic Commerce (Jun 2026), commercetools (Jan 2026), nShift (Feb 2026), Invisible Tech (Mar 2026)

**Fraud & returns:** Ravelin 2026 Consumer Fraud Report, Clarity AI + ReturnPro (Feb 2026), Forasoft Retail Loss Prevention 2026, NRF shrink data, ReturnGO

**Voice AI:** My AI Frontdesk 2026 State of AI in Retail, CloudTalk (Feb 2026), Callfy (Dec 2025), Gorgias 2026 CX Benchmark

**MCP commerce:** Shopify (4 official MCP servers), Salesforce B2C Commerce MCP Shopper Service, Vistoya MCP Marketplaces (Mar 2026), FastMoss

**Retail media:** Skai State of Retail Media 2026, TrueFan AI (Apr 2026), IndMoney Zepto ad revenue analysis (Jun 2026), Osmos AI (Jul 2026)

**Financials:** Zepto DRHP/UDRHP FY26, Blinkit Q2 FY26 earnings (1,816 stores, 3,000 target), Redseer Report

**q-commerce GitHub:** mmohammedfahim/Quick-Commerce-Operational-Intelligence-Dashboard, logeshkannan19/Darkstore-supply-chain-ai, saadshaikh1023/Dark_store, DanishShaikh18/QuickCommerce-Intelligence-Suite, arjun11goel/quick-commerce-war-room, allaboutaayushi/Quick_Commerce_Intelligence_System

**YC S26:** Pango.ai (Agentic OS for e-commerce logistics), Touchmark (quality-based LLM pricing)
