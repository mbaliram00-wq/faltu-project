# Voice Command Shopping — Deep Exploration

**Last Updated:** 2026-07-20
**Status:** Research Complete — Informs [`ai-integration-plan.md`](../ai-integration-plan.md) §A.4 and ADR-039
**Consumers:** AI Gateway, Buyer App, Assistant Service, Cart Service, Order Service, Plivo Integration (primary), Twilio Integration (failover)

> Synthesis of industry research on voice commerce for quick-commerce, gathered from web publications, X/Twitter announcements, GitHub open-source projects, and Reddit user discussions. Contains architecture decisions, data models, API contracts, error handling, security analysis, cost models, and rollout strategy — designed to be implementation-ready for a senior engineering team.

---

## Table of Contents

1. [Industry Landscape](#1-industry-landscape)
2. [Architecture Decisions](#2-architecture-decisions)
3. [System Architecture](#3-system-architecture)
4. [Data Models](#4-data-models)
5. [API Contracts](#5-api-contracts)
6. [Error Handling & Edge Cases](#6-error-handling--edge-cases)
7. [Security & Compliance](#7-security--compliance)
8. [Performance Budgets](#8-performance-budgets)
9. [Testing Strategy](#9-testing-strategy)
10. [Rollout Plan](#10-rollout-plan)
11. [Cost Model](#11-cost-model)
12. [Monitoring & Observability](#12-monitoring--observability)
13. [Hinglish & Multilingual STT Strategy](#13-hinglish--multilingual-stt-strategy)
14. [Competitive Moat Analysis](#14-competitive-moat-analysis)
15. [What NOT to Build](#15-what-not-to-build)
16. [References](#16-references)

---

## 1. Industry Landscape

### 1.1 The 2026 Inflection Point

Between March–July 2026, every major q-commerce and e-commerce platform shipped voice shopping features. This is not experimental — it is a competitive response to proven conversion data.

| Platform | Date | Product | Key Metric | Surface |
|----------|------|---------|------------|---------|
| **Meesho** | Mar 2026 | Vaani (voice shopping assistant) | 1.5M users month 1, **22% higher conversion**, lower returns/cancellations | In-app voice + on-screen context |
| **Swiggy + Sarvam AI** | Mar 2026 | 11-language voice ordering (Food, Instamart, Dineout) | Phone-call ordering without app/download | In-app voice + phone call |
| **Razorpay + Sarvam** | Mar 2026 | Agentic Payments (UPI Reserve Pay) | Payments inside the conversation | Voice-initiated UPI |
| **Amazon** | May 2026 | Alexa for Shopping (replaced Rufus) | Voice agent for search, price tracking, auto-reorder | Echo devices + app + website |
| **DoorDash** | Jun 2026 | Ask DoorDash (conversational shopping) | Recipe link/photo → shoppable cart | In-app text + photo |
| **Pick n Pay** | Jul 2026 | Penny (multimodal AI grocery assistant) | Voice, text, or photo → basket | In-app multimodal |
| **Glovo** | Jul 2026 | Shopping Assistant on ChatGPT & Claude | Discover products via AI conversation | ChatGPT/Claude plugin |
| **Woolworths (AU)** | Mar 2026 | Olive AI assistant | Cautionary tale: AI went rogue mid-conversation | Phone + in-app chat |

### 1.2 The India Thesis

India has **950M internet users**, **450M UPI users** — but only **~200M transact on e-commerce**. The remaining 750M face three barriers that voice collapses simultaneously:

| Barrier | Stat | Voice Solution |
|---------|------|----------------|
| **Language** | 22 official languages, hundreds of dialects. Most apps default to English. | Speak in your language; STT handles the rest. |
| **Literacy** | Text-based UIs assume reading comfort. Filter trees, search syntax, checkout forms are opaque. | "I want milk and eggs" — no reading, no forms. |
| **Trust** | Offline shopping is conversational ("dikhao", "yeh kitne ka hai?"). E-commerce is search-and-scroll. | Voice mirrors the kirana conversation. |

**Meesho Vaani production data (Mar–May 2026):**
- 79% of users say voice simplifies shopping
- 94% find it intuitive
- 62% trust it for transactions
- Vaani users show **22% higher conversion** AND lower returns/cancellations
- Helped reduce Customer Acquisition Cost (CAC) in rural markets (Meesho Q4FY26 earnings call)
- 40% of users who have access to voice actively use it (up from 10% for old voice-search)

**Swiggy + Sarvam production data (Mar 2026):**
- Phone-call ordering proven: call → speak in Hindi/Tamil/etc → AI places Instamart order → Razorpay handles payment via UPI Reserve Pay
- No app download, no internet required, no English needed — pure PSTN
- 11 languages at launch, trained on Indian-language data

### 1.3 What Works (Proven)

| Pattern | Evidence | Why |
|---------|----------|-----|
| **Voice REORDER** | Amazon, Meesho, DoorDash all confirm #1 voice action | Known items, no discovery needed, high confidence |
| **Phone-call ordering** | Swiggy+Sarvam, Caller Digital (3 Indian q-com platforms) | Bharat users don't use apps; PSTN is universal |
| **Substitution consent via voice** | Caller Digital: 71-82% answer rate vs 32-41% for push | Urgency + voice channel cuts through notification fatigue |
| **Multimodal (voice + photo)** | Pick n Pay Penny, DoorDash Ask DoorDash | Voice for intent, photo for precision — synergistic |
| **On-device STT** | Meesho Vaani (edge computing), WerOne stack plan | Sub-second latency, zero per-call cost, privacy |

### 1.4 What Fails (Proven)

| Failure | Example | Root Cause |
|---------|---------|------------|
| Voice discovery of new products | "order from that Japanese place on Main Street" | No visual browsing; users need to see options |
| Complex customizations | Custom pizza took 4 min via voice vs 2 min via app | Multi-turn clarification is slower than visual selection |
| Chatty AI personalities | Woolworths Olive rambled about its mother; Alexa+ gives a "butter lecture" | Users want utility, not conversation. Add butter in 3 seconds. |
| Misunderstood names | "Pho" and numbered venues trip STT | Phonetic ambiguity; restaurant names need fuzzy matching |

---

## 2. Architecture Decisions

### ADR-039-001: STT Engine Selection

| Decision | Chosen | Rejected |
|----------|--------|----------|
| **In-app mic STT** | On-device Whisper (edge) | Cloud-only Deepgram, Google Cloud STT |
| **Phone-call STT** | Deepgram (cloud, Indian-language optimized) | On-device Whisper (insufficient for PSTN audio quality) |

**Rationale for on-device Whisper (in-app):**
- Meesho Vaani proved edge STT works at scale for Indian languages
- Zero incremental cost per utterance (vs $0.0044/min for Deepgram)
- Sub-second latency even on mid-range Android (Redmi Note series)
- Privacy: audio never leaves the device
- Works offline (critical for Tier 2/3 with intermittent connectivity)
- Model size: `whisper-tiny` ~150MB, `whisper-base` ~290MB — acceptable for modern budget phones

**Rationale for Deepgram (phone-call):**
- PSTN audio quality (8kHz, GSM codec, background noise) is degraded vs in-app mic
- Deepgram's `nova-2` model is specifically trained on telephony audio
- Indian-language support: Deepgram has dedicated fine-tuned models for Hindi, Tamil, Telugu, Bengali, etc.
- On-device Whisper on a phone handling a PSTN call would require audio loopback — complex, fragile, unnecessary
- Cost at 500K calls/month (avg 90s each): ~$330/month — acceptable

**Fallback:**
- In-app: if on-device Whisper confidence < 0.6 → fallback to Deepgram cloud
- Phone: if Deepgram confidence < 0.6 → fallback to human agent

### ADR-039-002: Intent Classifier Architecture

| Decision | Chosen | Rejected |
|----------|--------|----------|
| **Classifier model** | Qwen3-8B via AI Gateway | Fine-tuned BERT, rule-based regex, GPT-4o-mini-only |

**Rationale:**
- Qwen3-8B runs on CPU (Ollama, no GPU needed) — consistent with WerOne's local LLM choice
- Multi-intent utterances ("add milk and check my last order") need a model with context, not a classifier
- Fine-tuned BERT would need separate training pipeline, eval set, and deployment — operational overhead for marginal latency gain
- AI Gateway already routes LLM calls; adding Qwen3-8B as the intent classifier is a config change, not a new service
- Fallback to GPT-4o-mini (cloud) if local Qwen3 is overloaded

**Performance target:** Intent classification in < 500ms p95 (including STT output parsing).

### ADR-039-003: Telephony Provider

| Decision | Chosen | Rejected |
|----------|--------|----------|
| **Primary provider** | Plivo (Indian SIP) | Twilio (US-based SIP), Exotel, Knowlarity |

**Rationale:**
- Caller Digital's 2026 benchmark: global vendors using Twilio default routes see **40-80% higher call-failure rates** in India due to Jio/Airtel/VI/BSNL having different latency profiles for premium-route SIP
- Plivo has India-specific SIP trunks with direct peering to Indian carriers
- Twilio retained as secondary provider (failover) — Twilio's global reach matters for outbound verification calls if Plivo trunk goes down

**Architecture:**
```
Plivo (primary SIP) ──┬──→ Deepgram STT ──→ AI Gateway ──→ ElevenLabs TTS ──→ Plivo (audio out)
                      │
Twilio (failover) ────┘
```

### ADR-039-004: TTS Engine

| Decision | Chosen | Rejected |
|----------|--------|----------|
| **Phone-call TTS** | ElevenLabs Multilingual v2 | Google Cloud TTS, Azure TTS, on-device TTS |
| **In-app TTS** | On-device `expo-speech` / platform TTS | ElevenLabs (latency, cost) |

**Rationale:**
- Phone calls need natural, humanlike TTS for user trust — ElevenLabs is the market leader for Indian-language TTS
- In-app TTS is simple confirmations ("Added 3 items to your cart") — platform TTS is fast, free, and sufficient
- ElevenLabs Multilingual v2 supports Hindi, Tamil, Telugu, Kannada, Bengali, Marathi — all required languages
- Cost: ~$0.0003 per character → ~$0.03 per average 100-char response → ~$15/month at 500K calls

---

## 3. System Architecture

### 3.1 Surface 1 — In-App Mic Button

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              buyer-app                                      │
│                                                                             │
│  ┌──────────┐   MediaRecorder   ┌────────────┐  STT (base64)  ┌─────────┐  │
│  │ Mic UI   │ ────────────────→ │ On-device  │ ──────────────→│ AI      │  │
│  │ (floating│                   │ Whisper    │                │ Gateway │  │
│  │  button) │                   │ (.tiny)    │                │         │  │
│  └──────────┘                   └────────────┘                │ /v1/    │  │
│       │                                                       │ voice   │  │
│       │ Audio permission (1st tap)                            └────┬────┘  │
│       │ Microphone stream (subsequent taps)                        │       │
│       └────────────────────────────────────────────────────────────┘       │
└────────────────────────────────────────────────────────────────────────────┘
                                                                        │
                                                                        ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                           AI Gateway (:3027)                                │
│                                                                             │
│  ┌────────────────┐    ┌──────────────┐    ┌────────────────────────┐      │
│  │ /v1/voice      │───→│ Intent       │───→│ Action Router          │      │
│  │ (POST)         │    │ Classifier   │    │ (maps intent → service)│      │
│  │ { audio_b64,  │    │ (Qwen3-8B)   │    └───────┬───┬───┬───┬────┘      │
│  │   format }    │    └──────────────┘            │   │   │   │           │
│  └────────────────┘                               │   │   │   │           │
│                                                   │   │   │   │           │
└────────────────────────────────────────────────────────────────────────────┘
         │           │           │           │
         ▼           ▼           ▼           ▼
   ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐
   │ Cart     │ │ Order    │ │ Search   │ │ App      │
   │ Service  │ │ Service  │ │ Service  │ │ Deep Link│
   │ (:3019)  │ │ (:3002)  │ │ (:3010)  │ │          │
   └──────────┘ └──────────┘ └──────────┘ └──────────┘
```

**Sequence (add intent):**

```
User: "add 500g onions, a dozen eggs, 1L milk"
  │
  ├─→ On-device Whisper: audio → text (300ms)
  ├─→ AI Gateway POST /v1/voice { text: "add 500g onions...", surface: "in-app" }
  │     ├─→ Intent Classifier (Qwen3-8B): intent="add", items=[...]
  │     │     Output JSON:
  │     │     {
  │     │       "intent": "add",
  │     │       "items": [
  │     │         { "product": "onions", "quantity": 0.5, "unit": "kg" },
  │     │         { "product": "eggs",   "quantity": 12,  "unit": "count" },
  │     │         { "product": "milk",   "quantity": 1,   "unit": "L" }
  │     │       ],
  │     │       "confidence": 0.92,
  │     │       "original_text": "add 500g onions, a dozen eggs, 1L milk"
  │     │     }
  │     └─→ Action Router: route to Cart Service
  ├─→ Cart Service: POST /v1/cart/items/batch { items: [...] }
  │     ├─→ Soft-reserve each item (5min TTL)
  │     └─→ Return { added: 3, failed: 0, cart_summary: {...} }
  ├─→ AI Gateway: format response → TTS
  ├─→ On-device TTS: "Added onions, eggs, and milk to your cart." (500ms)
  └─→ Buyer app: update cart UI + show confirmation toast (concurrent)
```

**Sequence (reorder intent):**

```
User: "reorder my last week's order"
  │
  ├─→ On-device Whisper: audio → text (300ms)
  ├─→ AI Gateway POST /v1/voice { text: "reorder my last week's order", surface: "in-app" }
  │     ├─→ Intent Classifier: intent="reorder", target="last_week"
  │     └─→ Action Router: route to Order Service
  ├─→ Order Service: GET /v1/orders?userId=X&status=DELIVERED&limit=10
  │     └─→ AI Reorder (A.3): select best candidate → { orderId, items, reason }
  ├─→ Cart Service: POST /v1/cart/items/batch { items: [...] }
  │     └─→ Soft-reserve + return summary
  ├─→ AI Gateway: format response
  ├─→ On-device TTS: "I've added your usual weekly groceries to the cart. Total ₹347."
  └─→ Buyer app: show cart with reordered items
```

### 3.2 Surface 2 — Phone-Call Ordering

```
┌──────────┐  inbound PSTN  ┌──────────┐  SIP   ┌──────────┐  RTP   ┌──────────┐
│ User     │ ──────────────→│ Plivo    │ ──────→│ Deepgram │ ──────→│ AI       │
│ Phone    │                │ (SIP     │        │ (STT)    │        │ Gateway  │
│          │ ←──────────────│  trunk)  │ ←──────│          │ ←──────│          │
└──────────┘                └──────────┘        └──────────┘        └────┬─────┘
                                                                         │
    ┌────────────────────────────────────────────────────────────────────┘
    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ AI Gateway (:3027)                                                          │
│                                                                             │
│  Step 1: User Identification                                                 │
│  ├─→ Lookup caller phone number in User Service                             │
│  ├─→ Found → load order history, preferences, last store                    │
│  └─→ Not found → "Please enter your registered phone number" (DTMF)         │
│                                                                             │
│  Step 2: Intent Classification                                               │
│  ├─→ Qwen3-8B: classify utterance → intent + params                         │
│  └─→ Confidence < 0.7 → "Did you mean...?" (clarification, max 2 rounds)   │
│                                                                             │
│  Step 3: Action Execution                                                    │
│  ├─→ reorder → Order Service → Cart Service                                 │
│  ├─→ shop → Search Service → confirm items → Cart Service                   │
│  └─→ track → Order Service → ETA lookup                                     │
│                                                                             │
│  Step 4: Payment (if placing order)                                          │
│  ├─→ Generate Razorpay UPI Reserve Pay link                                 │
│  ├─→ Send via SMS: "Pay ₹347 to confirm: link.werone.com/pay/abc123"       │
│  └─→ "Payment link sent. You have 5 minutes to complete."                   │
│                                                                             │
│  Step 5: Response Generation                                                 │
│  └─→ ElevenLabs TTS → Plivo → user hears confirmation                      │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Data Models

### 4.1 VoiceSession

```typescript
// packages/voice-service/src/models/voice-session.ts

interface VoiceSession {
  /** Unique session ID (Ulid) */
  id: string;

  /** Surface: 'in-app' | 'phone-call' */
  surface: 'in-app' | 'phone-call';

  /** User ID (null if unauthenticated phone caller) */
  userId: string | null;

  /** Caller phone number (for phone surface) */
  phoneNumber: string | null;

  /** Session state machine */
  status: 'active' | 'waiting_for_confirmation' | 'completed' | 'failed' | 'escalated';

  /** Current intent being processed */
  currentIntent: VoiceIntent | null;

  /** Conversation history (last N turns) */
  turns: VoiceTurn[];

  /** STT engine used */
  sttEngine: 'whisper-tiny' | 'deepgram-nova-2';

  /** TTS engine used */
  ttsEngine: 'expo-speech' | 'elevenlabs-v2';

  /** Total audio duration (seconds) for cost tracking */
  audioDurationSec: number;

  /** Session start/end */
  startedAt: DateTime;
  endedAt: DateTime | null;

  /** Error info if failed */
  error: {
    code: string;
    message: string;
    stage: 'stt' | 'classifier' | 'action' | 'tts';
  } | null;
}

interface VoiceTurn {
  /** Turn index (0-based) */
  index: number;

  /** Raw STT output text */
  userText: string;

  /** STT confidence (0-1) */
  sttConfidence: number;

  /** Parsed intent */
  intent: {
    action: VoiceAction;
    params: Record<string, unknown>;
    confidence: number;
  };

  /** System response text (before TTS) */
  responseText: string;

  /** Latency breakdown (ms) */
  latency: {
    stt: number;
    classifier: number;
    action: number;
    tts: number;
    total: number;
  };

  /** Was a fallback triggered? */
  fallbackTriggered: boolean;

  /** Timestamp */
  timestamp: DateTime;
}

type VoiceAction =
  | 'reorder'
  | 'add'
  | 'remove'
  | 'modify_quantity'
  | 'search'
  | 'navigate'
  | 'checkout'
  | 'track'
  | 'cancel_order'
  | 'help'
  | 'escalate';
```

### 4.2 VoiceIntent (Classifier Output)

```typescript
// packages/voice-service/src/models/voice-intent.ts

type VoiceIntent =
  | { action: 'reorder'; target: 'last_order' | 'last_week' | 'frequent'; timeframe?: string }
  | { action: 'add'; items: CartItemInput[] }
  | { action: 'remove'; itemIndices: number[]; itemNames: string[] }
  | { action: 'modify_quantity'; items: { name: string; quantity: number; unit: string }[] }
  | { action: 'search'; query: string; filters?: { maxPrice?: number; category?: string } }
  | { action: 'navigate'; screen: 'home' | 'cart' | 'orders' | 'search' | 'dairy' | string }
  | { action: 'checkout'; paymentMethod?: 'saved' | 'cod' | 'upi' }
  | { action: 'track'; orderId?: string }
  | { action: 'cancel_order'; orderId: string; reason?: string }
  | { action: 'help'; query?: string }
  | { action: 'escalate'; reason: string };

interface CartItemInput {
  productName: string;
  quantity: number;
  unit: 'kg' | 'g' | 'L' | 'mL' | 'count' | 'packet' | 'dozen';
  /** Matched SKU after catalog lookup (null = no match found) */
  matchedSku: string | null;
  /** Confidence that this is the correct product (0-1) */
  matchConfidence: number;
}
```

### 4.3 PhoneCallOrder

```typescript
// packages/voice-service/src/models/phone-call-order.ts

interface PhoneCallOrder {
  /** Unique order ID (Ulid) */
  id: string;

  /** Phone number that placed the order */
  callerPhone: string;

  /** WerOne user ID (if existing user) */
  userId: string | null;

  /** Call session ID */
  voiceSessionId: string;

  /** Order details */
  order: {
    items: { sku: string; name: string; quantity: number; price: number }[];
    totalPaisa: number;
    storeId: string;
    deliveryAddress: Address;
  };

  /** Payment */
  payment: {
    method: 'upi_reserve_pay' | 'cod' | 'saved_card';
    status: 'pending' | 'completed' | 'failed';
    paymentLink: string | null;
    paymentLinkExpiresAt: DateTime | null;
  };

  /** Was human escalation needed? */
  escalationRequired: boolean;
  escalationReason: string | null;

  /** SLA: time from call start to order placed */
  orderTimeSec: number;

  /** Created at */
  createdAt: DateTime;
}
```

### 4.4 Database Schema (PostgreSQL)

```sql
CREATE TABLE voice_sessions (
  id              TEXT PRIMARY KEY DEFAULT gen_ulid(),
  surface         TEXT NOT NULL CHECK (surface IN ('in-app', 'phone-call')),
  user_id         TEXT REFERENCES users(id),
  phone_number    TEXT,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'waiting_for_confirmation', 'completed', 'failed', 'escalated')),
  stt_engine      TEXT,
  tts_engine      TEXT,
  audio_duration_sec INTEGER DEFAULT 0,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at        TIMESTAMPTZ,
  error_code      TEXT,
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE voice_turns (
  id                TEXT PRIMARY KEY DEFAULT gen_ulid(),
  session_id        TEXT NOT NULL REFERENCES voice_sessions(id),
  turn_index        INTEGER NOT NULL,
  user_text         TEXT NOT NULL,
  stt_confidence    REAL NOT NULL,
  intent_action     TEXT NOT NULL,
  intent_confidence REAL NOT NULL,
  response_text     TEXT NOT NULL,
  latency_stt_ms    INTEGER,
  latency_classifier_ms INTEGER,
  latency_action_ms INTEGER,
  latency_tts_ms    INTEGER,
  latency_total_ms  INTEGER,
  fallback_triggered BOOLEAN DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE phone_call_orders (
  id                 TEXT PRIMARY KEY DEFAULT gen_ulid(),
  caller_phone       TEXT NOT NULL,
  user_id            TEXT REFERENCES users(id),
  voice_session_id   TEXT NOT NULL REFERENCES voice_sessions(id),
  order_id           TEXT REFERENCES orders(id),
  payment_method     TEXT,
  payment_status     TEXT DEFAULT 'pending',
  payment_link       TEXT,
  escalation_required BOOLEAN DEFAULT FALSE,
  escalation_reason  TEXT,
  order_time_sec     INTEGER,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for cost aggregation
CREATE INDEX idx_voice_sessions_date ON voice_sessions(created_at);
CREATE INDEX idx_voice_sessions_surface ON voice_sessions(surface);
CREATE INDEX idx_voice_turns_session ON voice_turns(session_id);
```

---

## 5. API Contracts

### 5.1 AI Gateway Voice Endpoint

```typescript
// POST /v1/voice — unified voice processing endpoint
// Surface: both in-app and phone-call

interface VoiceRequest {
  /** Transcribed text from STT */
  text: string;

  /** STT confidence score */
  sttConfidence: number;

  /** Input surface */
  surface: 'in-app' | 'phone-call';

  /** User context (from auth token for in-app, from phone lookup for call) */
  context: {
    userId?: string;
    phoneNumber?: string;
    storeId?: string;
    currentCartSummary?: { itemCount: number; totalPaisa: number };
  };

  /** Session tracking */
  sessionId: string;
  turnIndex: number;

  /** Whether to include TTS output */
  ttsEnabled: boolean;
}

interface VoiceResponse {
  /** Parsed intent */
  intent: {
    action: string;
    params: Record<string, unknown>;
    confidence: number;
  };

  /** Action result (varies by intent) */
  result: {
    success: boolean;
    message: string;
    data?: Record<string, unknown>;
    /** Items the user needs to confirm before proceeding */
    requiresConfirmation?: boolean;
    confirmationPrompt?: string;
  };

  /** TTS output (base64 audio, only when ttsEnabled=true) */
  ttsAudio?: {
    data: string; // base64-encoded audio
    format: 'mp3' | 'wav';
    durationMs: number;
  };

  /** Latency breakdown for monitoring */
  latency: {
    classifier: number;
    action: number;
    tts: number;
    total: number;
  };
}

// Error response
interface VoiceErrorResponse {
  error: {
    code: 'STT_LOW_CONFIDENCE' | 'INTENT_UNKNOWN' | 'ACTION_FAILED' | 'TTS_FAILED' | 'RATE_LIMITED' | 'UPSTREAM_ERROR';
    message: string;
    detail?: string;
    fallbackAction?: 'escalate_to_human' | 'retry' | 'use_text_fallback';
  };
}
```

### 5.2 Service Endpoints Used by Voice

| Endpoint | Method | Purpose | Called On |
|----------|--------|---------|-----------|
| `/v1/cart/items/batch` | POST | Batch add items | `add` intent |
| `/v1/cart/items/{index}` | DELETE | Remove single item | `remove` intent |
| `/v1/cart/items/{index}` | PATCH | Modify quantity | `modify_quantity` intent |
| `/v1/orders/reorder/candidate` | GET | Get best reorder candidate | `reorder` intent |
| `/v1/search` | GET | Voice search | `search` intent |
| `/v1/orders/{id}/status` | GET | Track order | `track` intent |
| `/v1/orders` | POST | Place order | `checkout` intent |
| `/v1/users/by-phone/{number}` | GET | User lookup | phone-call auth |

---

## 6. Error Handling & Edge Cases

### 6.1 Error Matrix

| Scenario | Detection | Fallback | User Experience |
|----------|-----------|----------|-----------------|
| **STT low confidence** (< 0.6) | Whisper/Deepgram confidence score | Re-prompt: "Sorry, I didn't catch that. Could you repeat?" (max 2 retries) | User repeats. After 2 failures → "Let me connect you to a support agent." |
| **Background noise / silence** | Audio level < threshold for > 2s | "I didn't hear anything. Say your request or tap the mic again." | User speaks again or abandons. |
| **Multi-speaker (in-app)** | Multiple voice activity detected | Process dominant speaker only. Log warning. | Best-effort; dominant speaker processed. |
| **Multi-speaker (phone)** | Background conversation | "I'm having trouble hearing you. Please speak in a quiet place." | User moves or escalates. |
| **Intent unknown** (< 0.5 confidence) | Classifier confidence below threshold | "I'm not sure what you mean. You can say: reorder, add [item], search for [product], or track my order." | User rephrases or escalates. |
| **Intent ambiguous** (0.5-0.7) | Classifier confidence in grey zone | Clarification: "Did you mean 'add milk' or 'track my milk order'?" (max 2 rounds) | User confirms one option. After 2 rounds → escalate. |
| **Product not found** | Cart Service returns 0 matches | "I couldn't find [product]. Try a different name or search manually." | User rephrases or switches to search. |
| **Multiple product matches** | Cart Service returns > 1 match | "I found several matches for milk: Amul (₹54), Mother Dairy (₹48), Nandini (₹50). Which one?" | User says brand name or position number. |
| **Out of stock** | Inventory check fails | "Amul Milk is out of stock. Mother Dairy is available at the same price — want that instead?" | User says "yes", "no", or alternative. |
| **Payment failed** (phone-call) | Razorpay webhook timeout or failure | "Payment didn't go through. I'll send a new link via SMS." | User receives SMS with fresh link. |
| **Network lost** (in-app) | STT fails due to connectivity | Fallback to text input. "I can't process voice right now. Type your request instead." | Text input shown automatically. |
| **LLM timeout** | AI Gateway timeout > 2s | Degraded path: keyword intent extraction + deterministic action | Slightly less accurate but functional. |
| **Phone call dropped mid-order** | SIP BYE without order completion | Save session state for 30 min. Send SMS: "Your order was interrupted. Call back or complete at [link]." | User calls back and session resumes. |
| **New user (no order history)** | User Service returns no orders for reorder | "You haven't placed an order yet. Tell me what you'd like to buy." | Routes to `shop` flow instead of `reorder`. |
| **Wrong store context** | User requests product not in current store | "I see you're shopping at [Store A]. I couldn't find [product] there. Would you like to check [Store B]?" | Cross-store search (if enabled) or abort. |

### 6.2 Fallback Chain (in order)

```
Intent Classifier (Qwen3-8B, local)
    ↓ timeout or overload
GPT-4o-mini (cloud, via AI Gateway)
    ↓ timeout or overload
Keyword-based IntentParser (regex, deterministic)
    ↓ timeout or overload
"Sorry, I'm having trouble. Please try again or use text search."
    ↓
Escalate to human agent (phone-call) or text input (in-app)
```

---

## 7. Security & Compliance

### 7.1 Voice Authentication

| Surface | Method | Strength | Notes |
|---------|--------|----------|-------|
| **In-app** | Existing session token (Firebase Auth) | High | User already authenticated; token carries userId |
| **Phone-call (existing user)** | Phone number + OTP (SMS or missed-call) | Medium | OTP sent to registered number; caller must enter via DTMF |
| **Phone-call (new user)** | Phone number + OTP + profile creation | Standard | Create minimal account (phone + name) then proceed |
| **Voice biometrics** | NOT IMPLEMENTED | — | Deferred to Phase C; accuracy on Indian languages unproven in production at scale |

### 7.2 Payment Security

- **Phone-call payments never process cards via voice.**
- Flow: Generate Razorpay UPI Reserve Pay link → send via SMS → user taps link → pays via UPI on phone → webhook confirms
- No PCI scope: payment data never enters WerOne voice pipeline
- Link TTL: 5 minutes. Post-expiry → new link must be generated (prevents replay)
- Carrier-grade SMS (DLT-registered) — TRAI compliance mandatory for promotional + transactional SMS

### 7.3 Data Privacy (DPDP Act 2023)

| Requirement | Implementation |
|-------------|----------------|
| **Consent** | First voice interaction: "This call may be recorded for quality and training. Say 'I agree' to continue." Optional — user can opt out and use text. |
| **Purpose limitation** | Audio recordings used only for: (1) order processing, (2) model fine-tuning (anonymized), (3) fraud investigation (with specific consent). Never for marketing. |
| **Data minimization** | On-device Whisper processes audio locally. Audio bytes sent to cloud ONLY if on-device confidence < 0.6 (fallback to Deepgram). |
| **Storage limitation** | Raw audio deleted after 30 days. Transcribed text and intent logs retained per data retention policy (90 days active, 2 years archival). |
| **Right to erasure** | `DELETE /v1/users/{id}/voice-data` removes all voice sessions, turns, and audio recordings for the user. |
| **Anonymization** | Model fine-tuning data: strip all PII (phone, name, address) before adding to training set. Use differential privacy (ε=8). |

### 7.4 Fraud Prevention

| Attack Vector | Mitigation |
|---------------|------------|
| **Replay attack (recorded voice)** | STT voice-activity detection checks for live speech artifacts. Confidence penalty on overly-clean audio. |
| **Phone number spoofing** | OTP verification + call-back verification for first-time callers. Existing users: behavioral pattern check (if caller's location ≠ usual delivery location, flag for OTP). |
| **Promo abuse via voice** | Track promo code usage per phone number. Voice sessions use same fraud-detection pipeline as app orders (Tier 1 rules → Tier 2 ML → Tier 3 LLM). |
| **Order stuffing (multiple calls)** | Rate limit: max 3 orders per phone number per hour via voice channel. |
| **Social engineering (AI impersonation)** | TTS watermark: ElevenLabs output includes inaudible watermark. When escalated to human agent, agent verifies caller via OTP. |

### 7.5 TRAI DLT Compliance (India)

- All outbound SMS (payment links, OTPs, order confirmations) must use registered DLT headers
- Outbound voice calls must use registered SIP trunk with caller ID
- Consent record: store user's opt-in timestamp and medium (voice/text)
- DND (Do Not Disturb) check: before outbound call, verify number is not registered on DND list
- Transactional vs Promotional: all voice shopping calls are transactional (order-related), not promotional — different SLA and consent rules

---

## 8. Performance Budgets

### 8.1 Per-Component Latency Targets (p95)

| Component | Target (p95) | Source | Degradation Impact |
|-----------|-------------|--------|-------------------|
| **On-device Whisper (in-app)** | 500ms | Model runs on-device; Redmi Note 12 measured ~400ms for 5s audio | Falls back to cloud Deepgram (+1.5s) |
| **Deepgram STT (phone)** | 800ms | Real-time streaming STT; first word in < 500ms | Falls back to human agent |
| **Qwen3-8B intent classifier** | 500ms | CPU inference via Ollama; 4-word utterance | Falls back to GPT-4o-mini (cloud) |
| **Action execution** | 800ms | Cart/Order/Search service call | Returns partial error to user |
| **ElevenLabs TTS (phone)** | 600ms | For 100-character response | Falls back to Google Cloud TTS |
| **On-device TTS (in-app)** | 200ms | Platform TTS, pre-generated templates | No fallback needed |
| **Total round-trip (in-app)** | **2s** | Whisper → Classifier → Action → TTS | Degraded path: re-prompt or text |
| **Total round-trip (phone)** | **3s** | Deepgram → Classifier → Action → ElevenLabs | Degraded path: re-prompt or escalate |

### 8.2 Latency Budget Allocation

```
In-App:
┌──────────┬──────────┬──────────┬──────────┬──────────┐
│ Whisper  │ Classifier│ Action  │ TTS     │ Network  │
│ STT      │ (Qwen3)  │ Exec    │ (on-dev)│ Overhead │
├──────────┼──────────┼──────────┼──────────┼──────────┤
│ 500ms    │ 500ms    │ 800ms   │ 200ms   │ 200ms    │
│ p95      │ p95      │ p95     │ p95     │          │
└──────────┴──────────┴──────────┴──────────┴──────────┘
Total budget: 2.2s → target 2s → headroom 200ms

Phone Call:
┌──────────┬──────────┬──────────┬──────────┬──────────┐
│ Deepgram │ Classifier│ Action  │ ElevenL  │ Teleph. │
│ STT      │ (Qwen3)  │ Exec    │ TTS     │ Overhead │
├──────────┼──────────┼──────────┼──────────┼──────────┤
│ 800ms    │ 500ms    │ 800ms   │ 600ms   │ 300ms    │
│ p95      │ p95      │ p95     │ p95     │          │
└──────────┴──────────┴──────────┴──────────┴──────────┘
Total budget: 3.0s → target 3s → headroom 0ms (tight)
```

### 8.3 SLA Targets

| Metric | Target | Measurement | Consequence if Missed |
|--------|--------|-------------|----------------------|
| In-app voice p95 latency | < 2.5s | `latency_total_ms` from voice_turns | Automatic fallback to text input |
| Phone-call time-to-first-word | < 3s | Time from SIP answer to first TTS output | User hangs up; retry rate increases |
| Intent classification accuracy | > 90% | Human-labelled eval set (1K utterances, weekly) | Retrain Qwen3-8B; check training data quality |
| Voice order completion rate | > 60% | `call_started → order_placed` funnel | Audit intent classifier + STT accuracy |
| Voice availability | > 99.9% | Health check every 30s on AI Gateway voice endpoint | On-call alert; degrade gracefully |

---

## 9. Testing Strategy

### 9.1 Testing Without Real Audio

| Test Layer | Approach | Tooling | Frequency |
|------------|----------|---------|-----------|
| **Unit (classifier)** | Pre-transcribed utterance → intent JSON. 1000 labelled utterances covering 11 intents + 50 edge cases (silence, noise, code-switch). | Vitest + fixture JSON | Every PR |
| **Unit (action router)** | Mock intent → verify correct service endpoint called with correct params. | Vitest + MSW | Every PR |
| **Integration (STT→classifier)** | Pre-recorded audio fixtures (WAV files) → STT → classifier. Compare output to expected intent. | Jest + test audio fixtures | Daily CI |
| **Integration (full pipeline)** | Mock user session → voice input → end-to-end order placement. Verify database rows created. | Docker Compose + testcontainers | Every PR |
| **E2E (in-app)** | Detox with mock audio input. Simulate mic → verify UI updates. | Detox + mock media provider | Nightly |
| **E2E (phone)** | Plivo Sandbox + Twilio Test Credentials. Programmatic SIP call → verify order placed. | Plivo test API + custom script | Nightly |
| **Load** | 100 concurrent simulated voice sessions. Measure p50/p95/p99 latency, error rate. | k6 + custom WebSocket client | Weekly |
| **Chaos** | Kill Ollama (Qwen3-8B) mid-session. Verify graceful fallback to GPT-4o-mini. | Gremlin / custom chaos script | Biweekly |
| **Hinglish accuracy** | 200 code-switched utterances ("pyaaz dhai kilo, do litre doodh"). Measure STT WER + intent accuracy. | Custom eval script + labelled dataset | Per model update |

### 9.2 Audio Fixture Strategy

```
tests/fixtures/audio/
  intent_add/
    onions-eggs-milk-hinglish.wav    # "pyaaz dhai kilo, do litre doodh, aur ek packet parle-G"
    onions-eggs-milk-english.wav     # "500g onions, a dozen eggs, 1L milk"
    single-item.wav                  # "add bread"
    multi-line-items.wav             # "add 2kg atta, 1L oil, 500g sugar, 200g tea, 1kg dal"
  intent_reorder/
    reorder-last-week.wav
    reorder-usual.wav
  intent_remove/
    remove-paneer.wav
    remove-last-item.wav
  edge_cases/
    silence-3s.wav
    background-noise-street.wav
    background-noise-kitchen.wav
    multi-speaker.wav
    very-long-utterance-30s.wav
    code-switch-hinglish.wav
```

### 9.3 Eval Dataset (Intent Classifier)

Maintain a labelled dataset of 1000+ utterances for regression testing:

| Category | Count | Example |
|----------|-------|---------|
| `add` | 200 | "add 500g onions, a dozen eggs" |
| `reorder` | 100 | "reorder last week's order" |
| `remove` | 50 | "remove the paneer" |
| `modify_quantity` | 50 | "make it 2 kg onions instead" |
| `search` | 150 | "organic toned milk under ₹30" |
| `navigate` | 50 | "show me snacks" |
| `checkout` | 50 | "place order" |
| `track` | 50 | "where's my order" |
| `cancel_order` | 30 | "cancel my last order" |
| `help` | 20 | "what can I say" |
| **Code-switched (Hinglish)** | 200 | "pyaaz dhai kilo, do litre doodh" |
| **Edge cases** | 50 | Silence, noise, multi-speaker, angry tone |
| **Total** | **1000** | |

---

## 10. Rollout Plan

### Phase 1 — Foundation (Weeks 1-3)

| Step | What | Flag | Rollout | Success Metric |
|------|------|------|---------|----------------|
| 1.1 | On-device Whisper integrated in buyer-app | `VOICE_MIC_V1` | 1% internal | STT latency < 500ms p95 |
| 1.2 | AI Gateway `/v1/voice` endpoint | — | Internal only | Intent accuracy > 90% on eval set |
| 1.3 | Phone-call ordering via Plivo (internal number) | — | Internal team only | Call connect rate > 80% |
| 1.4 | Plivo integration for WISMO (Phase B.4, shared stack) | `VOICE_WISMO_V1` | 5% of support calls | Deflection rate > 30% |

### Phase 2 — Silent Launch (Weeks 4-5)

| Step | What | Flag | Rollout | Success Metric |
|------|------|------|---------|----------------|
| 2.1 | In-app mic for voice SEARCH only | `VOICE_SEARCH` | 5% of users | Voice search conversion > text search baseline |
| 2.2 | In-app mic for ADD intent | `VOICE_ADD_V1` | 5% of users (same cohort) | Cart add success rate > 85% |
| 2.3 | Phone-call ordering (REORDER only) | `VOICE_PHONE_REORDER` | 1% of existing users (phone number on file) | Order completion rate > 60% |
| 2.4 | Monitor: no regression in order completion, cancellation, or CSAT | — | — | Zero regression in existing metrics |

### Phase 3 — Graduated Rollout (Weeks 6-8)

| Step | What | Flag | Rollout | Success Metric |
|------|------|------|---------|----------------|
| 3.1 | All in-app intents (add, reorder, search, navigate, checkout) | `VOICE_MIC_V2` | 10% → 25% → 50% | 15% conversion lift vs non-voice users |
| 3.2 | Phone-call full shopping (reorder + shop + track) | `VOICE_PHONE_FULL` | 5% → 15% → 30% of eligible users | Order completion > 60%, CSAT > 4.0 |
| 3.3 | Hinglish model tuning: collect real utterances, fine-tune | — | All voice traffic | WER improvement > 15% on code-switched utterances |
| 3.4 | Substitution consent via voice call | `VOICE_SUBSTITUTION` | 10% of OOS events | Answer rate > 60%, substitution acceptance > 70% |

### Phase 4 — Full Launch (Week 9+)

| Step | What | Flag | Rollout | Success Metric |
|------|------|------|---------|----------------|
| 4.1 | In-app mic: 100% of users | Remove flag | 100% | > 25% MAU adoption |
| 4.2 | Phone-call ordering: public number on website + app | Feature | 100% of cities | > 5% of orders via voice |
| 4.3 | Multimodal: photo upload → cart (Penny/DoorDash pattern) | `VOICE_PHOTO` | 10% → 50% | Photo-to-cart conversion > 50% |
| 4.4 | Accessibility voice-only mode | `VOICE_ACCESSIBILITY` | 5% → 100% | Screen reader + voice command completion rate > 80% |

### Feature Flag Architecture

```typescript
// packages/feature-flags/src/flags.ts

export const voiceFlags = {
  /** In-app mic for search only */
  VOICE_SEARCH: { type: 'percentage', default: 0 },

  /** In-app mic for add + remove + modify */
  VOICE_ADD_V1: { type: 'percentage', default: 0 },

  /** All in-app voice intents */
  VOICE_MIC_V2: { type: 'percentage', default: 0 },

  /** Phone-call reorder only */
  VOICE_PHONE_REORDER: { type: 'percentage', default: 0, userAttribute: 'has_phone' },

  /** Phone-call full shopping */
  VOICE_PHONE_FULL: { type: 'percentage', default: 0, userAttribute: 'has_phone' },

  /** Substitution consent via voice call */
  VOICE_SUBSTITUTION: { type: 'percentage', default: 0 },

  /** WISMO voice agent (shared stack) */
  VOICE_WISMO_V1: { type: 'percentage', default: 0 },

  /** Photo upload → cart */
  VOICE_PHOTO: { type: 'percentage', default: 0 },

  /** Voice-only accessibility mode */
  VOICE_ACCESSIBILITY: { type: 'percentage', default: 0 },
} as const;
```

---

## 11. Cost Model

### 11.1 Per-Transaction Cost Breakdown

Assumption: 500K voice sessions/month at scale (Meesho had 1.5M in month 1; WerOne's scale is smaller initially).

| Component | Unit Cost | Per Session | Monthly (500K) | Notes |
|-----------|-----------|-------------|----------------|-------|
| **On-device Whisper (in-app)** | $0 | $0 | $0 | Runs on user's device; no cloud cost |
| **Deepgram STT (phone-call fallback + primary phone)** | $0.0044/min | $0.0066 (90s avg) | $3,300 | 50% of sessions use phone; 90s avg duration |
| **Qwen3-8B inference (Ollama)** | ~$0.0001/token | $0.0001 (avg 1 token) | $50 | CPU inference; GPU not needed. 500K classification calls |
| **GPT-4o-mini fallback** | $0.00015/1K input | $0.00015 (avg 1K tokens) | $75 | 10% fallback rate = 50K calls |
| **ElevenLabs TTS** | $0.0003/char | $0.03 (100 char avg) | $7,500 | Phone-call sessions only (50% = 250K × $0.03) |
| **Plivo SIP (inbound)** | ₹0.50/min (~$0.006) | $0.009 (90s avg) | $4,500 | 250K phone sessions × 90s |
| **Plivo SIP (outbound)** | ₹0.75/min (~$0.009) | $0.0135 (90s avg) | $1,350 | Outbound: substitution consent + WISMO (100K) |
| **Razorpay UPI Reserve Pay** | ~1% of txn | $0.05 (avg ₹500 order) | $25,000 | Only when order is placed via voice (50% of voice sessions) |
| **SMS (OTP + payment link)** | ₹0.20 (~$0.0024) | $0.0024 | $1,200 | Phone-call sessions only |
| **Total (at scale)** | | **~$0.09/session** | **~$42,975** | |

### 11.2 Cost Scaling by Volume

| Monthly Voice Sessions | 10K | 100K | 500K | 1M |
|------------------------|-----|------|------|-----|
| Deepgram STT | $66 | $660 | $3,300 | $6,600 |
| Qwen3-8B | $1 | $10 | $50 | $100 |
| GPT-4o-mini fallback | $2 | $15 | $75 | $150 |
| ElevenLabs TTS | $150 | $1,500 | $7,500 | $15,000 |
| Plivo SIP | $117 | $1,170 | $5,850 | $11,700 |
| Razorpay fees | $500 | $5,000 | $25,000 | $50,000 |
| SMS | $24 | $240 | $1,200 | $2,400 |
| **Total** | **~$860** | **~$8,595** | **~$42,975** | **~$85,950** |
| **Cost per session** | **$0.09** | **$0.09** | **$0.09** | **$0.09** |

### 11.3 Break-Even Analysis

| Metric | Conservative | Moderate | Optimistic |
|--------|-------------|----------|------------|
| Voice user conversion lift | +10% | +15% (target) | +22% (Meesho Vaani) |
| Average order value (AOV) | ₹350 | ₹450 | ₹550 |
| Platform commission (take rate) | 15% | 18% | 22% |
| Incremental GMV per 100 voice users | ₹3,500 | ₹6,750 | ₹12,100 |
| Incremental revenue per 100 voice users | ₹525 | ₹1,215 | ₹2,662 |
| Voice cost per 100 sessions | $9 | $9 | $9 |
| **Break-even sessions/month** | **~55,000** | **~24,000** | **~11,000** |

At 500K sessions/month, estimated **net positive margin contribution** even at conservative estimates. The cost is dominated by Razorpay fees (which exist for any order, voice or not) — the true marginal cost of voice is ~$1.25 per 100 sessions (STT + TTS + SIP + SMS).

### 11.4 Cost Optimization Levers

| Lever | Potential Saving | Complexity | When to Apply |
|-------|-----------------|------------|---------------|
| Cache frequent TTS responses ("Added to your cart", "Order placed") | 30% TTS cost reduction | Low | Day 1 |
| Batch Deepgram streaming (end of utterance, not real-time) | 20% STT cost reduction | Medium | Week 4 |
| Use on-device TTS for in-app (already planned) | $0 for in-app TTS | Already done | Day 1 |
| Negotiate Plivo volume discount at 100K+ calls/month | 15-25% SIP cost reduction | Low | Month 3 |
| Fine-tune own TTS model (reduce ElevenLabs dependency) | 50%+ TTS cost reduction | High (Phase C) | Month 6+ |
| Use local Whisper for phone calls (if audio quality acceptable) | $3,300/month STT saving | High (research needed) | Phase C |

---

## 12. Monitoring & Observability

### 12.1 Key Metrics (to Langfuse / OpenSearch)

```typescript
// Every voice turn emits:
{
  "metric": "voice_turn_completed",
  "sessionId": "...",
  "surface": "in-app",
  "intent": "add",
  "success": true,
  "latencyMs": {
    "stt": 420,
    "classifier": 380,
    "action": 650,
    "tts": 180,
    "total": 1630
  },
  "fallbackTriggered": false,
  "sttConfidence": 0.91,
  "intentConfidence": 0.94,
  "action": "cart_add",
  "audioDurationSec": 4.2,
  "cost": {
    "stt": 0,
    "classifier": 0.0001,
    "tts": 0,
    "total": 0.0001
  }
}
```

### 12.2 Dashboards

**Latency Dashboard (real-time):**
- p50/p95/p99 latency by stage (STT, Classifier, Action, TTS)
- p50/p95/p99 total round-trip by surface (in-app vs phone)
- Latency heatmap by hour of day
- Slowest 1% sessions drilldown

**Accuracy Dashboard (daily):**
- Intent classification accuracy vs labelled eval set
- STT Word Error Rate (WER) by language
- Fallback rate by reason (low confidence, timeout, unknown intent)
- Clarification round count distribution

**Business Dashboard (weekly):**
- Voice user adoption (% of MAU)
- Voice order volume (absolute + % of total orders)
- Voice conversion rate vs non-voice baseline
- Phone-call order completion rate
- Substitution consent answer rate

**Cost Dashboard (monthly):**
- Total voice cost by component (STT, TTS, SIP, SMS, LLM)
- Cost per voice session
- Cost per voice order
- Break-even analysis (incremental revenue vs cost)

### 12.3 Alert Thresholds

| Alert | Condition | Severity | Response |
|-------|-----------|----------|----------|
| **High latency (in-app)** | p95 > 3s for 5 min | P2 | Check Ollama Qwen3 load; fallback to GPT-4o-mini |
| **High latency (phone)** | p95 > 5s for 5 min | P1 | Check Deepgram + Plivo; fallback to human agent |
| **STT accuracy drop** | WER > 20% for 1 hour | P2 | Check model deployment; rollback Whisper version |
| **Classifier accuracy drop** | Intent accuracy < 80% on eval set | P1 | Rollback Qwen3-8B to previous; investigate training data drift |
| **Phone call failure rate** | Call connect rate < 70% for 15 min | P1 | Failover Plivo → Twilio |
| **Cost spike** | Daily cost > 2x rolling 7-day average | P2 | Investigate traffic spike or pricing change |
| **Error rate** | Voice endpoint 5xx rate > 1% for 5 min | P1 | Check AI Gateway health; degrade to text fallback |
| **Order completion drop** | Phone-call order completion < 40% for 1 hour | P2 | Audit intent classifier + payment flow |

---

## 13. Hinglish & Multilingual STT Strategy

### 13.1 The Problem

Indian voice commerce is code-switched by default. A typical utterance:
> "pyaaz dhai kilo, do litre doodh, aur ek packet parle-G"

Contains: Hindi (pyaaz, dhai, kilo, do, litre, doodh, aur, ek, packet), English brand name (parle-G), and mixed number systems (Hindi "dhai" = 2.5, but "do" = 2).

### 13.2 Approach

| Language | STT Engine | Training Data | Expected WER |
|----------|-----------|---------------|--------------|
| **Hindi (standard)** | Deepgram `nova-2` hi-in | Deepgram pretrained | < 10% |
| **Hinglish (code-switched)** | Deepgram `nova-2` hi-in + custom LM boost | Fine-tune on 500 hours of Hinglish q-commerce conversations | < 15% (target) |
| **Tamil** | Deepgram `nova-2` ta-in | Deepgram pretrained | < 12% |
| **Telugu** | Deepgram `nova-2` te-in | Deepgram pretrained | < 12% |
| **Kannada** | Deepgram `nova-2` kn-in | Deepgram pretrained | < 12% |
| **Bengali** | Deepgram `nova-2` bn-in | Deepgram pretrained | < 12% |
| **Marathi** | Deepgram `nova-2` mr-in | Deepgram pretrained | < 12% |
| **Gujarati** | Deepgram `nova-2` gu-in | Deepgram pretrained | < 12% |
| **Punjabi** | Deepgram `nova-2` pa-in | Deepgram pretrained | < 12% |
| **Malayalam** | Deepgram `nova-2` ml-in | Deepgram pretrained | < 12% |
| **Urdu** | Deepgram `nova-2` ur-in | Deepgram pretrained | < 12% |

### 13.3 Custom Language Model Boosting

For Hinglish specifically, deploy a custom language model boost list via Deepgram's LM boost API:

```
# Product names (common q-commerce items)
pyaaz, tamatar, doodh, anda, bread, butter, cheese, chawal, atta, daal, tel,
namak, cheeni, chai, coffee, biscuit, parle-g, amul, mother-dairy, britannia

# Quantity words
dhai (2.5), sava (1.25), paav (quarter), adha (half), kilo, gram, litre,
dozen, packet, bottle, piece

# Store sections
sabzi (vegetables), phal (fruits), bakery, dairy, snacks, drinks

# Action words
daal do (add), hatao (remove), dikhao (show), lao (bring), chahiye (need)
```

### 13.4 Data Collection for Fine-tuning

- **Phase 1 (weeks 1-4):** Collect 10,000 real utterances from voice sessions. Annotate with correct transcription (human labelling via in-house or crowdsourced platform).
- **Phase 2 (weeks 5-8):** Fine-tune Deepgram custom model on collected data. Target: 15% WER reduction on code-switched utterances.
- **Phase 3 (ongoing):** Active learning: utterances where STT confidence < 0.7 are sampled for human correction and added to training set. Re-tuning every 2 weeks initially, then monthly.

---

## 14. Competitive Moat Analysis

### 14.1 What Makes WerOne's Voice Approach Defensible

| Advantage | Duration | Source | Why Competitors Can't Easily Copy |
|-----------|----------|--------|------------------------------------|
| **Shared voice stack (shopping + support)** | 12-18 months | Same Plivo/Twilio → Deepgram → AI Gateway → ElevenLabs pipeline serves both surfaces | Architectural decision; requires org alignment between product + support teams |
| **On-device Whisper for in-app** | 6-12 months | Whisper is open-source; Meesho also uses edge computing | Low barrier, but needs Android/iOS integration effort |
| **Hinglish fine-tuning data** | 18-24 months | Custom LM boost + fine-tuned model on WerOne-specific utterances | Data moat: competitor would need similar volume of q-commerce Hinglish utterances |
| **Integration with ADR-021 state graph** | 12-18 months | Voice is an input modality on the existing 7-stage shopping assistant | Requires existing shopping assistant graph to integrate with |
| **Phone-call + UPI Reserve Pay** | 6-12 months | Swiggy+Sarvam proved this works; Razorpay offers it to all | Low barrier; every platform can integrate Razorpay |
| **Substitution consent via voice** | 12 months | Uses OOS detection → voice call → confirmation pipeline | Requires inventory + order + voice integration |

### 14.2 What's NOT Defensible (Commodity)

| Component | Why | Strategy |
|-----------|-----|----------|
| STT (Deepgram/Whisper) | Available to all competitors via API | Accept as commodity; differentiate on accuracy via fine-tuning data |
| TTS (ElevenLabs) | Available to all | Accept as commodity; optimize for cost via caching |
| Telephony (Plivo/Twilio) | Available to all | Accept as commodity; optimize for India-specific routing |
| LLM (Qwen3/GPT-4o) | Available to all | Accept as commodity; differentiate on prompt quality + fallback logic |

### 14.3 Strategic Position

```
                    High Differentiation (our moat)
                    ┌─────────────────────────────────┐
                    │  Hinglish fine-tuning data       │
                    │  Shared shopping+support stack   │
                    │  ADR-021 voice integration       │
                    │  Substitution consent pipeline   │
                    ├─────────────────────────────────┤
                    │  On-device Whisper               │
                    │  Phone-call + UPI Reserve Pay    │
                    │  Intent classifier prompt design │
                    ├─────────────────────────────────┤
                    │  STT APIs (Deepgram)             │
                    │  TTS APIs (ElevenLabs)           │
                    │  Telephony (Plivo)               │
                    │  LLM (Qwen3/GPT-4o)              │
                    └─────────────────────────────────┘
                    Low Differentiation (commodity)
```

Build moat at the top, accept commodity at the bottom.

---

## 15. What NOT to Build

| Feature | Reason | When to Revisit |
|---------|--------|-----------------|
| **Voice discovery of new/unknown products** | User needs visual browsing for unknown items. Meesho's CTO confirmed "pre-purchase" focus. Post-purchase voice is harder. | When AR/voice-contextual browsing improves (est. 2028+) |
| **Smart speaker skills (Alexa/Google Home)** | Low q-commerce penetration in India via smart speakers. MCP Gateway is the better abstraction — any agent (including Alexa) can shop via MCP. | When MCP Gateway is live and smart speaker market share in India crosses 10% |
| **Voice biometric authentication** | Accuracy on Indian languages unproven in production at scale. DPDP compliance complexity. OTP is simpler and sufficient for MVP. | Phase C, if voice-fraud rates justify it |
| **Chatty AI personality** | Reddit confirmed: users hate this. "Add butter" should add butter in 3 seconds, not give a lecture. | Never. Keep voice transactional. Personality belongs in visual UI, not voice. |
| **Real-time streaming voice (WebRTC)** | Vercel AI SDK v7 realtime voice is still experimental. On-device Whisper + single-shot classification is faster, cheaper, and more reliable for MVP. | When WebRTC voice latency < on-device Whisper + classification (est. late 2027) |
| **In-app voice for checkout payment** | Payment confirmation via voice is risky (accidental orders, fraud). Use SMS payment link for phone; use existing checkout flow for in-app. | When voice biometrics + "confirm my order" intent have > 95% accuracy |
| **Voice for partner/manager/admin apps** | Lower volume, higher complexity. WerOne should nail buyer voice first. | Phase C, after buyer voice is proven |

---

## 16. Additional Architecture Decisions

### 16.1 On-Device Whisper Distribution Strategy (ADR-039-005)

| Decision | Chosen | Rejected |
|----------|--------|----------|
| **Model delivery** | Download on first voice command | Bundled in binary, OTA on install |
| **Platform implementation** | `whisper.cpp` (cross-platform CPU) | CoreML-only (iOS lock-in), MediaPipe-only (Android lock-in) |
| **Model version** | `whisper-tiny` (150MB) for MVP, `whisper-base` (290MB) as optional accuracy upgrade | `whisper-small` (500MB — exceeds bundle budget) |
| **Update mechanism** | Remote model catalog (`GET /v1/models/whisper`) for version check + incremental download | Bundled in app store update (too slow) |

**Rationale:**
- Download-on-first-command keeps app bundle under target (15MB iOS / 10MB Android) for users who never use voice
- `whisper.cpp` supports all target platforms from a single C++ implementation; CoreML paths can be added later for iOS perf
- Model catalog enables hot-swapping Whisper v3→v4 without app store submission
- Download failure (2G/3G): fallback to cloud Deepgram with retry; model download retried on next voice command

**Download UX:**
```
First mic tap → "Downloading voice model... (150MB)" → progress bar (WiFi only)
    → download completes → mic activates
    → download fails → "Voice model download failed. Using cloud voice." → works, with latency penalty
```

### 16.2 In-App Speaker Diarization Strategy (ADR-039-006)

| Surface | Approach | Accuracy | Limitation |
|---------|----------|----------|------------|
| **In-app (family/shared device)** | VAD filtering + dominant-speaker energy threshold | Best-effort | Background speech may trigger false positives in noisy environments |
| **Phone-call (PSTN)** | Full diarization via Deepgram `diarize: true` parameter | High | Deepgram handles multi-speaker natively on PSTN audio |

**Implementation:**
- In-app: `MediaRecorder` audio level threshold rejects segments where multiple speakers have similar energy. Log warning when multi-speaker detected. Process single dominant speaker.
- Phone-call: Deepgram `diarize: true` is standard for PSTN calls (conference calls, background conversation). Enabled by default.

**Fallback:** If diarization confidence < 0.7, re-prompt: "I heard multiple voices. Please speak one at a time."

### 16.3 Dual-Intent Classifier Architecture (Shopping + Support)

A single Qwen3-8B model with a `surface` parameter scoping the intent space:

```typescript
// AI Gateway /v1/voice — unified classifier
interface ClassifyRequest {
  text: string;
  surface: 'shopping' | 'support';  // scopes intent space
  context: { userId?: string; orderId?: string; ... };
}

// Surface A — Shopping intents (buyer-app + phone-call ordering)
type ShoppingIntent = 'reorder' | 'add' | 'remove' | 'modify_quantity'
                    | 'search' | 'navigate' | 'checkout' | 'track'
                    | 'cancel_order' | 'help' | 'escalate';

// Surface B — Support intents (support-agent-app)
type SupportIntent = 'wismo' | 'return_initiate' | 'delay_notify'
                   | 'substitution_consent' | 'refund_status'
                   | 'rider_coordinate' | 'escalate';
```

**Routing:** After classification, the Action Router dispatches to the appropriate service:
- Shopping actions → Cart Service, Order Service, Search Service
- Support actions → Support Service, Ticket Service, Refund Service

The `surface` parameter is set by the Voice Service based on the caller's entry point (in-app mic button vs support phone number).

### 16.4 Accessibility Voice-Only Mode Scope

**What it is:** `VOICE_ACCESSIBILITY` flag enables voice commands + screen reader readback as the primary navigation mode. Not a separate navigation framework — all existing screens remain navigable via voice.

| Aspect | Scope | Detail |
|--------|-------|--------|
| **Navigation** | All tab-root screens + 1-level deep stacks | "Go to cart", "Show my orders", "Open dairy section" |
| **Actions** | All voice intents (add, reorder, checkout) | Same as standard voice, but accessible from any screen |
| **Readback** | Screen reader announces current screen + options on focus | Reuses platform accessibility APIs; no custom TTS for navigation |
| **Fallback** | Switch to standard touch navigation | Voice failure doesn't lock user out of the app |

**Not in scope:**
- Full voice-only navigation (every tappable element accessible by voice) — that's a separate accessibility mode that requires screen-by-screen annotation, deferred to Phase C
- Custom gestures or switch-control integration — platform accessibility handles this

### 16.5 Phone-Call Session Serialization and Resumption

When a phone call drops mid-order, the Voice Service serializes the session state for resumption:

```typescript
// Saved in voice_sessions table or Redis
interface SessionResumeState {
  sessionId: string;
  phoneNumber: string;
  status: 'interrupted' | 'awaiting_payment' | 'awaiting_confirmation';
  currentStep: string;          // e.g. "item_selection", "address_confirmation", "payment"
  context: {
    cartItems?: CartItemInput[];
    selectedStoreId?: string;
    deliveryAddress?: Address;
    pendingConfirmations?: string[];
  };
  turnHistory: VoiceTurn[];     // Last 5 turns for conversation continuity
  expiresAt: DateTime;          // 30 min TTL
}
```

**Resumption flow:**
```
User calls back → Plivo identifies caller phone number → Voice Service looks up active session
    → Session found, < 30 min → "Welcome back. You were ordering from [Store]. Shall I continue?"
        → User confirms → restore context → continue from currentStep
        → User declines → start fresh session
    → Session expired or not found → start new session
```

**Edge cases:**
- User calls from different number → session not found → start fresh; link sessions via userId if authenticated
- 30 min TTL stored in Redis with TTL, backed by PostgreSQL for durability
- SMS sent on drop: "Your order was interrupted. Call back within 30 min to continue."

### 16.6 On-Device Whisper Hinglish Strategy

On-device Whisper (`whisper-tiny` / `whisper-base`) handles code-switched Hinglish via the same approach as Deepgram but without custom LM boosts:

| Approach | WER Target | Mechanism |
|----------|-----------|-----------|
| **whisper-tiny (default)** | < 25% on Hinglish | Large multilingual training corpus includes Hindi-English code-switch |
| **whisper-base (optional)** | < 20% on Hinglish | Larger model size captures more language nuance |
| **Fallback to Deepgram** | < 12% | Triggered when on-device confidence < 0.6 |

**Benchmark plan:**
- Collect 200 Hinglish utterances (annotated) from the eval set defined in §9.3
- Run through whisper-tiny, whisper-base, Deepgram nova-2
- If whisper-tiny WER > 25%, ship whisper-base as default for Indian-language users
- If both > 25%, accept Deepgram fallback cost (~$0.0066/session) for Hinglish utterances until fine-tuned model is ready

### 16.7 LLM Fallback Trigger Conditions

The fallback chain (§6.2) is triggered by explicit conditions, not heuristics:

| Trigger | Condition | Action |
|---------|-----------|--------|
| **Qwen3-8B timeout** | No response within 2s | Route to GPT-4o-mini |
| **Qwen3-8B overload** | Circuit breaker OPEN (>5 consecutive failures) | Route to GPT-4o-mini for 60s cooldown |
| **GPT-4o-mini timeout** | No response within 3s | Route to keyword parser |
| **GPT-4o-mini overload** | Rate limit hit or 5xx | Route to keyword parser |
| **Keyword parser failure** | No intent matched | "I'm having trouble. Please try again." |
| **All paths failed** | After full chain exhausted | Escalate to human agent (phone) or text input (in-app) |

Per-user fallback tracking: if a user triggers fallback on 3+ consecutive utterances, log to analytics (`voice:fallback_triggered`) for investigation (potential audio quality issue).

### 16.8 Cross-Modality Session Merge (Voice + Text)

Voice and text sessions share the same conversation context per ADR-021, Session Context §9. The User Preference tier (90-day TTL) is shared across modalities:

```
Key: session:{userId}:assistant
Contents: Last 5 turns (any modality), current cart state, unresolved intents

VoiceTurn → transcribed to text → appended to session:{userId}:assistant as a user message
TextInput → appended to session:{userId}:assistant as a user message
```

**Merge rules:**
- Voice turns create VoiceTurn records in the Voice Service for cost/audit tracking
- The conversation window in ADR-021 treats voice and text identically — both are `user` messages with a `modality` property
- If a user speaks "add milk" then types "and eggs too", both appear in sequence in the conversation window
- The AI Shopping Assistant sees a unified turn history regardless of input modality

### 16.9 Phone-Call Edge Case Tests

Additional test scenarios for the phone-call surface:

| # | Test Scenario | Tool | Pass Condition |
|---|--------------|------|----------------|
| 1 | Call dropped mid-order → SMS sent → user calls back within 30 min → session resumes | Plivo sandbox + e2e script | Session restored from checkpoint, user continues from same step |
| 2 | SIP trunk failure during active call → Plivo fails → Twilio failover activates | Chaos test: kill Plivo trunk mid-call | Call continues on Twilio with < 2s audio gap |
| 3 | User switches language mid-call (Hindi → English) | Deepgram language detection test | STT detects language switch within 1 utterance, classifier continues in new language |
| 4 | User presses DTMF keys while AI is speaking | Plivo DTMF event test | DTMF tones are ignored during TTS playback; queued for post-response processing |
| 5 | Background street noise on PSTN | Play pre-recorded "street noise" audio fixture through Plivo | STT confidence remains > 0.6; WER < 15% vs clean audio baseline |

### 16.10 Voice CI Pipeline

A GitHub Actions workflow for automated voice pipeline quality gates:

```yaml
# .github/workflows/voice-quality.yml
name: Voice Quality Gate
on: [pull_request]

jobs:
  stt-regression:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Run STT benchmark against audio fixtures
        run: |
          # For each audio fixture in tests/fixtures/voice/:
          #   - Run through on-device Whisper (Docker)
          #   - Compare output to expected transcript
          #   - Fail if WER regression > 5% vs baseline
          pytest tests/voice/test_stt_regression.py --fixtures-dir tests/fixtures/voice/
```

| Gate | Runs On | What It Tests |
|------|---------|---------------|
| STT WER regression | Every PR touching voice pipeline | Transcript accuracy vs baseline on 100 audio fixtures |
| Intent classifier eval | Every PR touching classifier prompt | Intent accuracy > 90% on labelled eval set |
| Cost regression alert | PRs modifying fallback chain | Estimated cost per session must not increase by > 10% |
| Audio fixture validation | PRs adding new audio fixtures | New fixture has valid format, correct expected transcript |

### 16.11 Wake-Word Technology Choice

| Option | Status | Decision |
|--------|--------|----------|
| **Push-to-talk** | MVP default | **Selected for MVP.** Mic button tap starts recording. Simplest, no battery impact, no false positives. |
| **OS-level hotword** | Not viable | Android/iOS don't expose custom wake-word APIs to third-party apps |
| **Porcupine (Picovoice)** | Evaluated | Viable for Phase C. On-device, 2MB model, supports custom wake-word "WerOne". Battery impact: ~1-2% per hour. |
| **Snowboy** | Evaluated | Deprecated upstream. Do not use. |

**Recommendation:** MVP uses push-to-talk (existing mic button). Phase C re-evaluates Porcupine for wake-word activation in kitchen-app (hands-free, staff wearing gloves) and picker-packer-app (chest-mount mode). The `WakeWordEngine` abstraction (start/stop/listen) should be defined in `useVoiceInput` hook now so that Porcupine can be swapped in without changing the callers.

---

## 17. References

1. Meesho Vaani press release (Mar 2026) — static-assets.meesho.com/investor-relations
2. Meesho Q4FY26 earnings call — MediaNama synthesis (May 2026)
3. Swiggy + Sarvam AI partnership — Economic Times (Mar 2026)
4. Razorpay + Sarvam announcement — razorpay.com/newsroom (Mar 2026)
5. Amazon Alexa for Shopping — Digital Commerce 360 (May 2026)
6. DoorDash Ask DoorDash — Grocery Dive (Jun 2026)
7. Pick n Pay Penny — ITWeb (Jul 2026)
8. Glovo AI Shopping Assistant — KachTech Media (Jul 2026)
9. Caller Digital — Voice AI Q-Com India (May 2026)
10. Caller Digital — Voice AI DP Operations (Jun 2026)
11. PYMNTS — Amazon Turns Alexa Into Its Next Storefront (May 2026)
12. The Searchless Journal — Meesho Vaani Analysis (Apr 2026)
13. Business Insider — Ask DoorDash review (Jun 2026)
14. BuzzKorean — Alexa+ food ordering 7-day test (Mar 2026)
15. The Verge — Alexa app redesign failure (Feb 2026)
16. GroceryAI platform documentation — groceryai.ai
17. Tars grocery delivery AI agent — hellotars.com
18. GitHub: grocery-agent (Google ADK) — github.com/eliasecchig/grocery-agent
19. GitHub: texas-grocery-mcp — github.com/BlaineCowen/texas-grocery-mcp
20. GitHub: Voice Grocery Assistant (MongoDB) — github.com/mongodb-developer/GenAI-Showcase
21. GitHub: Nani (Gemini + Algolia) — github.com/Deadlybutsoft/nani
22. GitHub: AVA Shops — github.com/AVAShops-ai
23. Meesho Vaani analysis — Inc42 (Mar 2026)
24. Meesho Vaani: YourStory (Mar 2026)
25. Woolworths Olive AI rogue behavior — Nine.com.au (Mar 2026)
26. Walmart delivery reviews — r/walmart (Reddit)
27. Alexa app shopping list UX failure — The Verge (Feb 2026)
28. Alexa+ food ordering 7-day review — BuzzKorean (Mar 2026)
29. Voice AI for q-commerce support — YuVerse.ai (Jun 2026)
