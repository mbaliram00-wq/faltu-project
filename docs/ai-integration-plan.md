# AI Integration Plan

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> Phased, pragmatic plan for adding AI to WerOne. Builds on the foundation first and defers complex multi-agent features
> until the platform has production data volume. Cross-reference: `ROADMAP.md`, `ADR-021`, `SEARCH_ARCHITECTURE.md`,
> `docs/research/AI_USE_CASES_EXPLORATION_2026-07-19.md`.

---

## Updates from Research (July 2026)

**Three priority changes validated by industry data:**

| Change | From | To | Evidence |
|--------|------|----|----------|
| Retail Media / Ad Platform | Phase 4 P2 | **Phase 3 P1** | Zepto Atom ₹1,636 Cr FY26 (151% YoY), 60-70% margins, 5-8x RoAS for brands |
| MCP Consumer Gateway | Phase 4 | **Phase 3** | Shopify (4 servers), Salesforce MCP, WooCommerce all live. MCP is now commerce standard. |
| AI Image Forensics for Returns | Deferred | **Phase 2 (urgent)** | $100B+ annual returns fraud. Clarity AI 3.2s CV verification. 65% consumers say GenAI helps fake claims. |

**New features added (from R2):**

| Feature | Phase | Priority | Source |
|---------|-------|----------|--------|
| AI Voice Agent for WISMO + Returns | Phase B | P1 | 41% of brands deploying, 75-day payback. Voice is #1 channel for complex returns. |
| Predictive Rider Pre-Positioning | Phase B | P1 | Shipsy Astra pattern. Directly protects 10-min SLA. |
| Autonomous CX Agent (hybrid AI+human) | Phase B | P2 | CX cost 6-9% of order value at q-commerce scale. Shipsy Clara reference. |
| Picker Route Optimization | Phase B | P1 | Pure TSP over shelf coords. No ML needed. Zepto <76s pick-to-pack. |
| Dark Store Location AI | Phase C | P2 | Zepto 1,139 stores placed by AI. Expansion planning tool. |

**Design principle added:** All APIs must be machine-readable (JSON-LD + schema.org) from day one. Agentic commerce means AI agents will query catalog, cart, and checkout directly.

---

## Guiding Principles

1. **Foundation before features.** AI Gateway first — every future AI feature plugs into it.
2. **Data before intelligence.** Deterministic scoring works fine until you have 50K+ orders to train on.
3. **Cost controls on day one.** No AI feature ships without per-user token budgets and hard spending caps.
4. **Graceful degradation.** Every AI feature has a working fallback when models are down.
5. **Ship fast, evaluate continuously.** One LLM call beats a 7-stage graph until user behaviour proves otherwise.
6. **Design for agentic commerce.** Every API return structured data (JSON-LD, schema.org). MCP and A2A protocol support from Phase 1.

---

## Phase A — AI Foundation (Phase 2.5)

_Goal: Build the shared AI infrastructure and ship two high-value, low-risk features._

### A.1 — AI Gateway Service

**What:** A single internal service (`packages/ai-gateway`) that every AI feature calls. No service calls an LLM directly.

**Global timeout:** Every AI Gateway request enforces a hard global timeout (default 8s, configurable per feature). If the
combined time of cloud → local Ollama → cached response → degraded exceeds the timeout, the request fails open and
returns the degraded deterministic output for the feature. This prevents cascading fallback chains from blocking the hot
path.

```typescript
// packages/ai-gateway/gateway.ts — the entire public API
interface AIGateway {
  generate(params: {
    messages: ChatMessage[];
    feature: FeatureName; // 'reorder' | 'search' | 'substitution' | 'assistant'
    user?: { id: string; tier: 'free' | 'premium' };
    maxTokens?: number;
    traceId: string;
    timeoutMs?: number; // hard global timeout, default 8000, fail open on expiry
  }): Promise<StreamableResult>;
}
```

| Capability | Implementation | Benefit |
|------------|----------------|---------|
| Model routing | Classify task → route to cheapest adequate model | 50–80% cost reduction |
| Semantic cache | Embed query → check Redis for similar cached response (cosine > 0.95) | 30–60% latency reduction on repeats |
| Per-feature rate limits | Token bucket per `feature` + `userId` | Prevent runaway costs |
| Cost tracking | Log per-call: feature, model, tokens, latency, cache hit | Budget alerts, per-feature billing |
| Fallback chain | cloud → local Ollama → cached response → degraded deterministic (see per-feature table below) | No single point of failure |
| LLM circuit breaker | Per-model state machine (CLOSED/OPEN/HALF-OPEN). Opens after 5 consecutive failures or 30s timeout. Half-open after 60s cooldown. | Prevents cascading LLM failures |
| Provider abstraction | Swap OpenAI ↔ Anthropic ↔ Ollama via config | Zero vendor lock-in |

**File structure:**
```
packages/ai-gateway/
  gateway.ts           ← public API
  router.ts            ← model selection logic
  providers/
    openai.ts          ← OpenAI adapter
    anthropic.ts       ← Anthropic adapter
    ollama.ts          ← Ollama adapter (local Qwen3-8B)
  semantic-cache.ts    ← Redis-backed vector cache
  cost-tracker.ts      ← per-feature token & spend logging
```

**Effort:** ~1 week. Core interface < 20 lines, total ~200 lines with adapters.

**Dependencies:** Redis (already deployed), Ollama (new — `docker-compose` addition).

#### Degraded Deterministic Outputs Per Feature

When all three LLM tiers (cloud, local Ollama, cached response) are unavailable, each feature degrades to a documented
deterministic fallback:

| Feature | Degraded Output |
|---------|----------------|
| **Reorder** (A.3) | Return most recent successful order. No personalization. |
| **Semantic Search** (A.2) | BM25 keyword-only search. No vector reranking. |
| **Voice Intent** (A.4, B.4) | Keyword-based intent parser (regex). Falls back to human escalation if no match. |
| **Shopping Assistant** (C.1, ADR-021) | IntentParser regex → keyword search → price filter → quantity by popularity. No LLM stages run. |
| **Substitutions V2** (C.2) | Fall back to V1 deterministic scoring (60% cosine + 30% price + 10% brand). |
| **Content Moderation** (C.4) | Allow through, flag for async human review. |
| **Experimentation Pipeline** (D.3) | Skip pipeline for the cycle. No new experiments deployed. |
| **Social Listening** (D.2) | Skip cycle. No posts generated. |

---

### A.2 — Semantic Search RRF Fusion

**What:** Wire existing Qwen2 embeddings into Typesense search via Reciprocal Rank Fusion (RRF, k=60). Already defined in `SEARCH_ARCHITECTURE.md` — pulled forward.

| Query Type | BM25 Weight | Vector Weight | Detection |
|------------|-------------|---------------|-----------|
| Navigational ("dominos sector 29") | 70% | 30% | Query has brand + location keywords |
| Exploratory ("quick dinner ideas") | 40% | 60% | Query has intent words, no brand |
| Exact product ("amul butter 500g") | 85% | 15% | Query matches product name in catalog |

**Effort:** 3 days — RRF fusion adapter for existing Search service (`:3010`).

---

### A.3 — AI Reorder Button

**What:** A single LLM call that reads the buyer's order history and adds the best candidate to cart with one tap.

```
buyer-app → API Gateway → assistant-service → AI Gateway → LLM
                                                              ↓
reads: last 10 orders for this userId
output: { reorderFromOrderId, items: [...] }
                                                              ↓
assistant-service → Cart Service → stock reservation
```

**Prompt:**
```
System: You are a reorder assistant for a grocery delivery app.
Select the best previous order to reorder based on:
1. Most recent successful order (preferred)
2. Order with the most items currently in stock
3. Order matching the user's typical purchase time (morning/evening)

Return exactly: { orderId, reason }

Current time: {{currentTime}}
User's last 10 orders: {{orders}}
```

**Fallback:** If LLM unavailable or confidence < 0.8, reorder most recent successful order deterministically.

**Effort:** 2 days (1 backend, 1 UI button in buyer-app).

**Success metric:** Reorder conversion > 20% (Blinkit benchmark).

---

### A.4 — Voice Commerce Foundation (Pulled Forward, from R3)

**What:** Two-surfaced voice shopping that reuses the AI Gateway + on-device Whisper + Plivo stack already planned.

**Why now (Jul 2026):** Between Mar–Jul 2026, Meesho (Vaani, +22% conversion), Swiggy+Sarvam (phone-call ordering in 11 languages), Amazon (Alexa for Shopping), DoorDash (Ask DoorDash), Pick n Pay (Penny), and Glovo (ChatGPT/Claude integration) all shipped voice shopping. The window to establish voice as a WerOne differentiator is closing. See [`research/VOICE_SHOPPING_EXPLORATION_2026-07-19.md`](research/VOICE_SHOPPING_EXPLORATION_2026-07-19.md) for full analysis.

**Surface 1 — In-App Mic Button:**

```
buyer-app mic → on-device Whisper (STT) → AI Gateway (intent classification)
    → 'reorder' → Order Service (last order → cart)
    → 'add' → Cart Service (batch add, multi-item parsing)
    → 'search' → Search Service (voice search via existing RRF)
    → 'checkout' → Order Service (place order)
```

| Intent | Example | Existing Endpoint | Latency Target |
|--------|---------|-------------------|----------------|
| `reorder` | "reorder my last week's order" | Order Service + AI Reorder (A.3) | < 2s |
| `add` | "add 500g onions, a dozen eggs, 1L milk" | Cart Service (batch add) | < 2s |
| `remove` | "remove the paneer" | Cart Service | < 1s |
| `modify_qty` | "make it 2 kg onions instead" | Cart Service | < 1s |
| `search` | "organic toned milk under ₹30" | Search Service + QCL (A.2) | < 3s |
| `navigate` | "show me snacks", "go to dairy" | App navigation (deep link) | < 1s |
| `checkout` | "place order", "pay now" | Order Service + Razorpay | < 5s |

**Surface 2 — Phone-Call Ordering (Bharat-first):**

```
inbound call → Plivo SIP → Deepgram (STT) → AI Gateway (intent + user lookup)
    → buyer identified via phone number
    → "reorder my usual" → last order → confirm → place
    → "I want milk and eggs" → search → confirm → add to cart → payment link via SMS
    → "track my order" → order lookup → ETA readout
```

| Capability | Detail |
|------------|--------|
| **Language** | 11 Indian languages (Hindi, Tamil, Telugu, Kannada, Bengali, Marathi, Gujarati, Punjabi, Malayalam, Urdu, Hinglish) |
| **Auth** | Phone number → OTP or missed-call verification |
| **Payment** | Razorpay UPI Reserve Pay (voice-initiated, no app switch) — same stack as Swiggy+Sarvam |
| **Fallback** | Escalate to human agent if intent confidence < 0.7 or user asks for human |
| **Edge case** | New user (no order history) → route to "create account" flow via SMS link |

**Architecture (shared across both surfaces):**

```
Voice Input (mic or phone call)
    │
    ▼
On-device Whisper / Deepgram ── STT (edge for mic, cloud for phone)
    │
    ▼
Intent Classifier (AI Gateway: Qwen3-8B or GPT-4o-mini)
    ├── reorder → Order Service → Cart Service
    ├── add/remove/modify → Cart Service
    ├── search → Search Service (existing RRF)
    ├── checkout → Order Service → Razorpay
    ├── track → Order Service → ETA
    └── fallback → human escalation
    │
    ▼
TTS (ElevenLabs for phone, on-device for mic)
    │
    ▼
Voice Response
```

**Stack:** On-device Whisper (edge) + Deepgram (cloud) + AI Gateway + ElevenLabs (TTS) + Plivo (SIP, primary) + Twilio (SIP, failover).

**Implementation pattern:**
1. Week 1 — In-app mic: wire on-device Whisper → AI Gateway → Cart/Order/Search services
2. Week 2-3 — Phone-call ordering: Plivo → Deepgram → AI Gateway → ElevenLabs → Order confirmation SMS
3. Week 3-4 — Hinglish/multilingual tuning: train intent classifier on code-switched utterances

**Effort:** 3-4 weeks total (2 surfaces can be built in parallel by separate engineers).

**Dependencies:** AI Gateway (A.1 — deployed), on-device Whisper (Edge LLM — planned), Plivo (primary SIP, in security audit), Twilio (failover SIP).

**Success metrics:**
| Metric | Target | How to Measure |
|--------|--------|----------------|
| In-app voice conversion | +15% vs text search | `voice_initiated → cart_added → order_placed` funnel |
| Phone-call order completion rate | > 60% | `call_started → order_placed` |
| Voice user adoption | > 25% of MAU in 90 days | `users_who_used_voice / total_active_users` |
| Intent accuracy | > 90% | Classifier eval against labelled test set (1000 utterances) |
| Voice ordering cost per order | < ₹5 | Total Telephony + STT + TTS + LLM / voice orders |

**Deferred (Phase C):**
- Full conversational voice shopping (multi-turn, ADR-021 state graph) — requires 50K+ orders for eval data
- Recipe-to-cart — "I want to make Carbonara" → ingredient extraction → cart — requires recipe ingestion pipeline

---

## Phase B — Smart Operations (Stage 3)

_Goal: AI-augmented operations that reduce friction. Buyer-facing AI limited to voice (A.4)._

### B.1 — Smart Substitutions V1 (Deterministic)

**What:** When a picker scans an out-of-stock item, the system suggests the best alternative:

```
substitution_score = 0.6 * cosine_similarity + 0.3 * price_proximity + 0.1 * brand_match
```

```sql
CREATE TABLE substitution_acceptance (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id   TEXT NOT NULL,
  from_sku   TEXT NOT NULL,
  to_sku     TEXT NOT NULL,
  score      REAL NOT NULL,
  accepted   BOOLEAN,           -- NULL = shown only
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

This table feeds into Phase C's LLM-enhanced scoring.

**Effort:** 3 days. No LLM — pure embedding cosine from existing Qwen2 index.

---

### B.2 — Picker Route Optimization (New, from R2)

**What:** Reorder picklist by store layout proximity (ambient → chilled → frozen zones). Not ML — pure travelling-salesman over known shelf coordinates.

**Implementation:** Add `shelf_zone` and `shelf_position` to store's catalog schema. Sort picklist items by zone proximity + position adjacency. Zone order: ambient → dry → chilled → frozen (reduces cross-zone walking).

**Benchmark:** Shipsy: ambient→chilled→frozen reduces walk distance 20%. Zepto: <76s pick-to-pack.

**Effort:** 1 week (schema change + sort algorithm in Picker Service).

---

### B.3 — Predictive Rider Pre-Positioning (New, from R2)

**What:** Forecast order arrival rates at each dark store in 5-minute windows. Pre-position riders at store counter so they're physically present when pack completes.

**Architecture:**
```
Atlas (control tower) ── forecast order rate in 5-min windows
    │ (historical patterns + current app activity + promo flags)
    ▼
Astra (planning) ── pre-position riders at counter
    │
    ▼
Rider arrives before pack-complete → zero handoff wait
```

**Why it matters:** Each minute of rider arrival delay = 1 minute of 10-min SLA lost. Store-side budget is 5.5 min for pick+pack+handoff. A rider arriving 2 min late means 2 min stolen from the 5-min delivery window.

**Effort:** 2 weeks (forecasting model + rider dispatch coordination).

---

### B.4 — AI Voice Agent for WISMO + Returns (New, from R2)

**What:** AI voice agent handling inbound calls for order status, returns initiation, and delay queries. Voice is the #1 channel customers use for complex returns and fraud disputes (My AI Frontdesk 2026).

**Why P1:** 41% of retail brands deployed AI voice in 2026 (up from 9% in 2024). Average payback: 75 days. Voice agents deflect 30-50% of routine calls. CX cost in q-commerce reaches 6-9% of order value at scale without AI-native handling.

**Architecture:**
```
inbound call → Plivo SIP → STT (Deepgram/Whisper) → intent classification
    → order lookup (API) → response generation → TTS (ElevenLabs) → outbound
    → escalation to human agent on failure/edge case
```

**Stack:** Plivo SIP (primary) + Twilio SIP (failover) + Deepgram (STT) + AI Gateway (LLM) + ElevenLabs (TTS).

**Shared infra with Voice Commerce (A.4):** This feature reuses the same Plivo/Twilio → Deepgram → AI Gateway → ElevenLabs pipeline built for phone-call ordering. The two surfaces (support calls + shopping calls) share the telephony layer, STT/TTS models, and AI Gateway routing. Only the intent classifier's action space differs. Building both on the same stack reduces per-surface cost ~40%.

**Implementation pattern:** Start with outbound (proactive delay notifications), then inbound (WISMO + returns).

**Effort:** 2 weeks (1 for outbound, 1 for inbound). Integrates with existing support infrastructure.

---

### B.5 — Autonomous CX Agent (New, from R2)

**What:** Two-layer CX: (1) autonomous AI handles WISMO, delay notifications, substitution consent collection; (2) human escalation for edge cases. Shipsy Clara reference.

**Events the AI handles autonomously:**
- Order 90 seconds from SLA breach → proactive customer notification
- Substitution needed → capture consent via chat/voice without touching live agent
- "Where is my order?" → real-time status lookup + explanation
- Delivery window approaching → ETA push notification

**Effort:** 2-3 weeks (event-driven hooks in Order Service + AI Gateway integration).

---

### B.6 — AI Reply Suggestions for Support Agents

**What:** Classify support ticket → suggest 3 responses. Reduces handle time 30-50%.

**Effort:** 2 weeks (classifier + response generator via AI Gateway).

---

## Phase C — AI-Native Shopping (Stage 4 → 5)

_Goal: Conversational commerce + monetization. Prerequisite: 50K+ orders, 100+ stores, AI Gateway live._

### C.1 — AI Shopping Assistant (Full 7-Stage Graph)

Implementation per `ADR-021`. Key revisions from research:

| Aspect | Original ADR | Revised |
|--------|-------------|---------|
| Model | Qwen2 7B only | Multi-model via AI Gateway (Qwen3 for simple, GPT-4o-mini for complex) |
| Substitution | Probabilistic only | LLM-enhanced V2 after acceptance data accumulated |
| Evaluation | LLM-as-judge offline | + Experiment via `agentic_cart` flag against standard cart |
| Cold start | Qwen2 fallback chain | AI Gateway fallback chain (cloud → local → degraded) |
| Input surface | Text only | **Text + voice** (reuses A.4 in-app mic + STT pipeline) |

**Voice surface:** The 7-stage graph accepts voice input via the on-device Whisper pipeline built in A.4. Stage 1 (Cart Plan Generation) runs on the transcribed text — the same LLM call, same fallback chain, same eval framework. The voice path adds a TTS rendering step at Stage 7 (Content Refinement) to read back the cart summary. No graph modifications required — voice is an input/output modality on the existing state machine.

**Effort:** 4 weeks (LangGraph state machine + streaming UI + eval framework). Voice integration adds ~3 days for TTS output rendering.

---

### C.2 — LLM-Enhanced Substitutions V2

**Upgrade:** Replace probabilistic scoring with LLM reasoning when acceptance table has >10K rows.

```
OOS "Amul Butter 500g"
    │
    ├── Deterministic: 10 candidates (existing V1)
    ├── LLM scores each on:
    │     dietary fit (30%), meal fit (25%), price (20%), brand (15%), quality (10%)
    └── Boost by historical acceptance rate for user cohort
```

**Effort:** 1 week.

---

### C.3 — Retail Media / Ad Platform — AI Targeting (Raised to P1, from R2)

**What:** Zepto Atom proved this model: ₹1,636 Cr in FY26 (151% YoY), 60-70% margins. Brands on q-commerce get 5-8x RoAS (Redseer). Global RMN market ~$180B (Skai 2026).

**Phased rollout:**

| Phase | Capability | Effort | Revenue Target |
|-------|-----------|--------|----------------|
| V1 | In-app sponsored product listings (search + category pages) | 2 weeks | Early |
| V2 | PIN-code-level analytics for brand partners (Zepto Atom pattern) | 2 weeks | ₹X Cr/quarter |
| V3 | Zepto-GPT style NLP B2B analytics — natural language queries on transaction data | 2 weeks | Upsell from V2 |
| V4 | Off-site audience extension (retail media DSP) | 3 weeks | 60-70% margin |

**Key data:** 52% of advertisers reallocating from open web DSPs to retail media DSPs (Skai 2026). 2,468 brand partners spent on Zepto in FY26.

**Effort:** 3 weeks (V1-V2). V3-V4 incremental.

---

### C.4 — MCP Consumer Gateway (Accelerated from Phase 4, from R2)

**What:** Public MCP server (JSON-RPC 2.0 over Streamable HTTP) enabling third-party AI agents to shop on WerOne. **MCP is now the commerce standard** — Shopify (4 servers), Salesforce MCP Shopper Service, WooCommerce all ship MCP.

**Why accelerated:** MCP marketplaces are "the new storefronts for AI agents" (Vistoya 2026). 84% of commerce media leaders would invest in AI-generated answers (Koddi 2026). If competitors launch MCP-first shopping before WerOne, AI agents will prefer them.

**Tools:** `search_products`, `create_cart`, `add_line_item`, `calculate_totals`, `authorize_payment`, `complete_checkout`.

**Protocol:** Support both MCP and Google A2A (Agent-to-Agent) protocol.

**Rate limits:** anonymous 10/min, authenticated 100/min, premium 1000/min.

#### Security Model

**Identity:**
| Tier | Auth | Rate Limit | Tool Scope |
|------|------|------------|------------|
| Anonymous | API key | 10/min | `search_products` only |
| Authenticated | API key + JWK thumbprint | 100/min | All tools, cart scoped to agent identity |
| Premium | API key + JWK + signed mandate | 1000/min | All tools, cart + payment mandate |

**Isolation & Data Leakage:**
- Each agent identity gets an isolated `agentId` context. Cart A is never visible to Agent B.
- The Shared LLM State Graph (CONTEXT.md:603) runs in a **separate model instance** from the in-app AI Shopping Assistant. A separate Qwen2-7B container with its own context window prevents cross-surface prompt propagation.
- Tool parameters are validated against per-tool allowlist schemas before reaching the LLM:
  - `search_products`: `{query: string(max 200), storeId?: string, limit?: int(1-50)}`
  - `create_cart`: `{storeId: string, items: array(max 50)}`
  - `add_line_item`: `{cartId: string, productId: string, quantity: int(1-99)}`
- Parameter sanitization strips control characters, truncates to max lengths, and rejects malformed payloads with `400 PARAMETER_INVALID`.

**Audit Trail:**
```sql
CREATE TABLE mcp_audit_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id      TEXT NOT NULL,
  agent_tier    TEXT NOT NULL,
  tool          TEXT NOT NULL,
  params_hash   TEXT NOT NULL,           -- SHA-256 of params (no PII in log)
  success       BOOLEAN NOT NULL,
  error_code    TEXT,
  duration_ms   INTEGER NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
) PARTITION BY RANGE (created_at);
```
The audit log is append-only and retained 90 days. Anomalous behavior (rate limit bursts, mass order attempts, rapid parameter scanning) triggers an alert to the security team.

**Degradation paths:**
| Failure | Behavior |
|---------|----------|
| LLM engine down | Return `503 ENGINE_DEGRADED`. Tools that don't need LLM (`search_products`, `calculate_totals`) still work. |
| Cart service down | Return `503 CART_DEGRADED` for cart tools. Read-only tools (`search_products`) unaffected. |
| Payment service down | Return `503 PAYMENT_DEGRADED`. `complete_checkout` fails, `authorize_payment` queues for retry. |
| Agent exceeds rate limit | Return `429 RATE_LIMITED` with `Retry-After` header. |
| Unknown agent | Default to anonymous tier. |

**Effort:** 3 weeks for protocol + security layer, 1 week for audit trail + isolation.

---

### C.5 — Dark Store Location AI (New, from R2)

**What:** AI site selection using demand heatmaps (population density + traffic patterns + purchasing power + competitor proximity). Zepto placed 1,139 stores via this method.

**Effort:** 2 weeks (data pipeline + scoring model). Phase 3 — expansion planning tool.

---

## Phase D — Autonomous Commerce (Stage 5+)

_Goal: Self-driving operations, external agent integration, brand intelligence._

### D.1 — AI Image Forensics for Returns (Urgent — pulled to Phase 2, from R2)

**What:** AI-powered verification of return claim photos. ~10% of all returns fraudulent per NRF. 65% of consumers say GenAI makes faking refund claims easier (Ravelin 2026). $100B+ annual returns fraud.

**Capabilities:**
- Detect GenAI-manipulated images (metadata inconsistency, lighting/shadow artifacts)
- Auto-approve legitimate claims (< ₹200 auto-refund threshold)
- Escalate suspicious claims to human review
- Track fraud patterns per buyer for blacklisting

**Industry reference:** Clarity AI does 3.2-second verification using X-ray + computer vision (without opening boxes). ReturnPro partnership validates approach.

**Effort:** 2 weeks. Must ship with Phase 2 returns module.

---

### D.2 — Social Listening Agent

Compliance-first Reddit/social monitor: discover threads → draft grounded reply → human approves → post.

| Guardrail | Rule |
|-----------|------|
| Per-subreddit cap | Max 2 replies / 24h |
| Disclosure | On by default |
| Human approval | Required for every post |
| Account health | Pause on any removal or moderation reply |

**Effort:** 1 week (use reddit-ai-kit pattern).

### D.3 — Agentic Experimentation Pipeline

7-agent LLM pipeline for generating A/B experiment variants — copy, layout, pricing.

**Topology:** Sequential pipeline with deterministic gates between each agent:

```
Signal (analytics event, support trend, competitor move)
    │
    ▼
┌──────────────────────────────────────────────────────────────┐
│ Agent 1: Signal Analysis (LLM)        Budget: 2s            │
│ Input: raw signal. Output: structured hypothesis             │
│ Gate: confidence < 0.6 → discard signal                     │
├──────────────────────────────────────────────────────────────┤
│ Agent 2: Variant Generation (LLM)     Budget: 3s            │
│ Generate 3 variants from hypothesis (copy A/B/C)            │
│ Gate: variant fails brand check → regenerate (max 2)        │
├──────────────────────────────────────────────────────────────┤
│ Agent 3: Safety Filter (LLM)          Budget: 1s            │
│ Check each variant for policy violations, unsafe content     │
│ Gate: any variant flagged → escalate to HITL approval queue  │
├──────────────────────────────────────────────────────────────┤
│ Agent 4: Statistical Review (Deterministic)  Budget: 500ms  │
│ Validate: existing experiment overlap, sample size, duration │
│ Gate: conflicts with active experiment → queue for review    │
├──────────────────────────────────────────────────────────────┤
│ Agent 5: HITL Approval Gate (Human)    Budget: 24h max      │
│ Human reviews: variant content, safety pass, stat check     │
│ Gate: reject → feedback loop to Agent 2                      │
├──────────────────────────────────────────────────────────────┤
│ Agent 6: Deployment (Deterministic)    Budget: 1s           │
│ Create experiment in platform, assign traffic split          │
│ Gate: deploy fails → retry 2x → alert SRE                   │
├──────────────────────────────────────────────────────────────┤
│ Agent 7: Monitoring (Cron + LLM)       Budget: 30s          │
│ After 24h: analyze results, suggest winner or extend         │
│ Gate: significance < 95% → extend 24h (max 3 extensions)     │
└──────────────────────────────────────────────────────────────┘
```

**Eval framework:**
| Layer | Metric | Gate |
|-------|--------|------|
| Brand safety | Policy violation detected? | Reject before user-facing |
| A/B quality | Variant statistical validity | Significance > 95% |
| Human review | Moderator approves copy | Gate before deployment |

**Effort:** 3 weeks.

### D.4 — Touchmark-style Quality-Based LLM Pricing

Monitor YC S26 company Touchmark — prices AI by output quality instead of tokens. If the model matures, it could reduce WerOne's LLM costs significantly.

**Status:** Watch.

---

## Stack Reference

| Layer | Choice | Rationale |
|-------|--------|-----------|
| **LLM Gateway** | `packages/ai-gateway` (custom, ~200 LOC) | More predictable than LiteLLM. Avoids Vercel lock-in. |
| **Local LLM** | Ollama + Qwen3-8B | CPU-friendly (16GB RAM). Tool-calling reliable. |
| **Cloud LLM** | GPT-4o-mini (cheap) / Claude Sonnet (complex) | Industry standard, streaming support |
| **Edge LLM** | On-device Whisper (voice) | Privacy, offline capability |
| **TS Framework** | Vercel AI SDK Core (streaming). LangGraphJS/Mastra for complex graphs (Phase 5) | Start simple, upgrade when justified |
| **Vector DB** | pgvector | Already on PostgreSQL, no new infra |
| **Streaming** | Vercel AI SDK (useChat hook for buyer-app) | Already on Next.js/Expo |
| **Observability** | Langfuse (self-hosted) or custom OpenSearch logging | Existing OpenSearch |
| **Memory** | Redis (conversation cache) | Already deployed |
| **MCP** | `@ai-sdk/mcp` + custom server | Both MCP and A2A protocol support |

## Cost Budget Estimates

| Feature | Monthly Tokens (est.) | Monthly Cost (cloud) | Monthly Cost (local Ollama) |
|---------|----------------------|---------------------|----------------------------|
| AI Reorder | 500K | ~$0.75 | $0 |
| Semantic Search | 10M embeddings | ~$5 (embedding API) | $0 |
| Shopping Assistant | 50M | ~$75 | $0 (GPU req) |
| Substitutions V2 | 5M | ~$7.50 | $0 |
| Voice Commerce | 20M audio→text | ~$30 (Whisper API) | $0 (on-device) |
| AI Voice Agent | 5M | ~$7.50 | $0 |

## Key Metrics

| Metric | Target | How to Measure |
|--------|--------|----------------|
| AI reorder conversion | > 20% | `reorder_initiated → order_placed` funnel |
| Shopping assistant intent-to-cart | > 80% | `assistant_invoked → cart_assembled` |
| Assistant p95 latency | < 5s | Langfuse tracing per stage |
| Substitution acceptance rate | > 60% | `substitution_acceptance.accepted` ratio |
| AI Gateway uptime | > 99.9% | Health check every 30s |
| Cost per AI-assisted order | < ₹1 | Total AI spend / assisted orders |
| Voice agent deflection rate | > 30% | `voice_handled_autonomously / total_voice_calls` |
| In-app voice conversion lift | +15% vs text search | `voice_initiated → cart_added → order_placed` funnel |
| Phone-call order completion rate | > 60% | `call_started → order_placed` |
| Voice user adoption (90-day) | > 25% of MAU | `users_who_used_voice / total_active_users` |
| Voice ordering cost per order | < ₹5 | Total Telephony + STT + TTS + LLM / voice orders |
| Retail media revenue | TBD | Ad platform gross revenue |
