# ADR-021: AI Shopping Assistant — Multi-Prompt State Graph

**Status:** Accepted (implementation deferred) **Date:** 2026-07-18 **Last Updated:** 2026-07-20 **Cross-reference:**
[`ROADMAP.md`](../ROADMAP.md) Phase 5, [`ai-integration-plan.md`](../ai-integration-plan.md)

> **Deferral note:** The full 7-stage state graph is deferred to Phase 5 (2027 H1). Near-term AI investment follows the
> phased plan in `ai-integration-plan.md`: AI Gateway → semantic search RRF → AI reorder button → deterministic
> substitutions → full assistant. The architecture in this ADR remains the target, but implementation requires 50K+
> historical orders and 100+ stores to produce meaningful eval data and substitution acceptance patterns. The
> deterministic substitution formula (60% cosine + 30% price + 10% brand) defined in Stage 6 is adopted immediately as
> Smart Substitutions V1.

## Context

WerOne needs an AI-native shopping assistant that converts free-text intent ("quick dinner for two under ₹500") into a
purchasable cart in under 5 seconds. Traditional approaches fall into two camps, neither adequate:

| Approach                                     | Problem                                                                             |
| -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Single LLM call for end-to-end cart assembly | Hallucinates items, ignores inventory, no pricing guarantees, unpredictable latency |
| Rule-based intent → fixed bundle mapping     | Brittle, doesn't handle novel queries, no semantic understanding                    |

Uber Eats Cart Assistant and Gopuff's "Go" agent demonstrate that a **state graph with deterministic guardrails**
outperforms both. The core insight: LLMs handle ambiguity (intent parsing, substitution reasoning); deterministic code
handles retrieval, pricing, and constraint enforcement.

## Decision

Adopt a **multi-prompt state graph** with 7 stages, alternating LLM calls and deterministic gates:

```mermaid
graph TB
    UI[User Input] --> S0[Input Sanitizer]

    subgraph S0_sub[Stage 0: Input Sanitizer]
        S0[/Strip control chars,<br/>separate content from instructions/]
    end

    S0 --> S1

    subgraph S1_sub["Stage 1: Cart Plan (LLM — Qwen2 7B, 1s)"]
        S1[Generate structured plan<br/>{meal, cuisine, count, max_price}]
    end
    S1 -->|valid JSON| G1{Schema valid?}
    S1 -->|malformed| G1
    G1 -->|yes| S2
    G1 -->|no→retry max 2| S1
    G1 -->|still invalid→fallback| F1[IntentParser regex fallback]

    subgraph S2_sub["Stage 2: Candidate Retrieval (Deterministic, 500ms)"]
        S2[Vector search + keyword hybrid]
    end
    S2 --> G2{Any candidates?}
    G2 -->|yes→| S3
    G2 -->|none→| F2[Keyword-only Typesense search]

    subgraph S3_sub["Stage 3: Relevance Judge (LLM — Qwen2 7B, 2s)"]
        S3[Score candidates: fit, freshness, diet]
    end
    S3 -->|within 2s→| G3{Timeout?}
    S3 -->|LLM timeout→| F3[Skip to BM25 ranking]
    G3 -->|no→| S4
    G3 -->|yes→| F3

    subgraph S4_sub["Stage 4: Price Enforcement (Deterministic, 100ms)"]
        S4[Apply price caps, promotions]
    end
    S4 -->|over budget→| G4{Within budget?}
    G4 -->|no→| F4[Flag for substitution]
    G4 -->|yes→| S5

    subgraph S5_sub["Stage 5: Quantity Selection (Deterministic, 100ms)"]
        S5[Maximize completeness within budget]
    end
    S5 -->|over budget→| G5{Fits budget?}
    G5 -->|no→| F5[Drop lowest relevance item]
    G5 -->|yes→| S6

    subgraph S6_sub["Stage 6: Cart Assembly (Deterministic, 200ms)"]
        S6[Create cart, reserve inventory]
    end
    S6 -->|stockout→| G6{In stock?}
    G6 -->|no→| F6[Substitution engine]
    G6 -->|yes→| S7

    subgraph S7_sub["Stage 7: Content Refine (LLM — Qwen2 7B, 500ms)"]
        S7[Cart summary, substitution rationale]
    end
    S7 -->|success→| S75
    S7 -->|failure→| F7[Return raw cart, no summary]

    subgraph S75_sub["Stage 7.5: Content Safety (LLM-as-judge, 200ms)"]
        S75{Flag unsafe summary?}
    end
    S75 -->|clean→| OUT[Purchasable Cart]
    S75 -->|flagged→| H75[Escalate to human moderator]
    H75 -->|within 5 min→| OUT
    H75 -->|timeout 5 min→| AUTO[Auto-approve, log for audit]
    AUTO --> OUT
    S75 -->|gate unavailable→| OUT
```

### Key Design Properties

| Property                    | Mechanism                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Deterministic isolation** | Stages 2, 4, 5, 6 are pure TypeScript — no LLM involved. LLM only handles ambiguity (plan, judge, refine)                                  |
| **Per-stage timeout**       | Hard cut per stage. Budget sum: 4.6s across stages + 0.4s overhead = 5s total pipeline budget. Stage 7.5 (200ms) included in sum but excluded from time cascade. |
| **Time cascade**            | If a stage finishes early, surplus distributes proportionally to subsequent stages. Early exit from any stage advances immediately to next |
| **Graceful degradation**    | Each stage has a fallback. LLM unavailable → deterministic-only path (keyword search + price filter)                                       |
| **Observability**           | Each stage emits structured metrics: `stage_duration_ms`, `confidence`, `fallback_triggered`, `trace_id` (W3C `traceparent` propagated from incoming request — see ARCHITECTURE.md §19.2) |
| **Idempotent retry**        | Same plan hash → same candidates (cached). Cart mutations use idempotency keys                                                             |
| **Input sanitization**      | Stage 0 strips control characters, separates content from instructions, validates length (< 2K chars). Applied before every LLM call — not just Stage 1. MCP Gateway applies per-tool parameter allowlist schemas (see ai-integration-plan.md §C.4) |
| **Output validation**       | Every LLM output is schema-validated and range-checked before passing to the next stage. Malformed output triggers max 2 retries then fallback |
| **Content safety gate**     | Stage 7.5 runs a lightweight classifier on the cart summary before returning to buyer. Flagged content is escalated to human moderator with a **5-minute timeout** — auto-approve and log for audit if moderator doesn't respond. Gate unavailable → pass through (safe fallback). |

### Cold Start Degradation Path

When Qwen2 is unavailable (deployment, scaling, outage):

```
Full Graph ──[LLM unavailable]──→ Degraded Path
  Stage 0: skip (no LLM to inject into)
  Stage 1: replaced by IntentParser — regex + keyword extraction
           (meal_count, max_price, cuisine_hints from raw query)
  Stages 3,7: skipped entirely
  Stage 7.5: skipped (no LLM output to check)
  Stage 2: keyword-only search (Typesense, no vector embeddings)
  Stage 4: standard price filter (no deal optimization)
  Stage 5: quantity by popularity (no semantic relevance)
  Result: functional cart, no personalization
```

The `IntentParser` is a pure-TypeScript fallback with no dependencies. It extracts up to
`{max_price, meal_count, cuisine_hints}` from the query string using regex patterns. If parsing yields no constraints,
defaults apply: `meal_count=1, cuisine_hints=[]` — the cart contains top search results without filtering.

### Probabilistic Substitution Engine

When a selected item is out-of-stock during Stage 6:

| Factor                                       | Weight | Source          |
| -------------------------------------------- | ------ | --------------- |
| Semantic similarity (Qwen2 embedding cosine) | 60%    | Embedding index |
| Price proximity (±20% target)                | 30%    | Product catalog |
| Brand loyalty (same brand preferred)         | 10%    | User history    |

Scoring: `substitution_score = 0.6*cosine + 0.3*price_proximity + 0.1*brand_match`

If top substitution score < 0.5, omit item and note in cart summary.

### Evaluation Framework

Two-layer validation:

| Layer         | Method                                                                                            | Scope            | Frequency     |
| ------------- | ------------------------------------------------------------------------------------------------- | ---------------- | ------------- |
| Deterministic | Schema validity, item inclusion, quantity accuracy, price compliance                              | Every invocation | Runtime       |
| LLM-as-judge  | Qwen2 with human-calibrated rubric: semantic quality, constraint adherence, response groundedness | Sampling (10%)   | Offline batch |

## Consequences

- **Gain:** LLM handles all ambiguity without hallucinating prices or inventory. Deterministic stages guarantee prices
  are real and items are in stock. Cold start is safe — no single point of failure on LLM availability. Per-stage
  budgets prevent the "5-second hang" problem.
- **Lose:** Architectural complexity of a 7-stage state graph. Hard budget limits may truncate LLM reasoning on complex
  queries. Substitution engine requires embedding index co-located with Qwen2.
- **Risk:** If the LLM plan stage produces an unreasonable plan (e.g., "lobster thermidor" for "budget dinner"), all
  downstream stages produce garbage. Mitigation: Stage 1 output is schema-validated and range-checked before proceeding.
- **Key metric:** Intent-to-cart < 5s p95. Acceptance criteria: >80% of test queries produce a cart the user would check
  out (evaluated via LLM-as-judge + human spot-check).
