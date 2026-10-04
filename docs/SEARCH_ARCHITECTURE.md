# Search Architecture — Multi-Engine (Typesense + OpenSearch + Semantic)

**Last Updated:** 2026-07-25
**Status: Partial** — Postgres search always available. **Optional Typesense** when `TYPESENSE_URL` is set (`backend: "typesense"` with Postgres fallback). Full multi-engine (OpenSearch + semantic) remains Planned.

> Live: [modules/catalog.md](./modules/catalog.md) · `make typesense-up` · `pnpm typesense:reindex`

### Stage 2 opt-in Typesense

| Item | Value |
| --- | --- |
| Docker | `docker compose --profile search up -d typesense` (:8108, API key `xyz`) |
| Env | `TYPESENSE_URL=http://localhost:8108` · `TYPESENSE_API_KEY=xyz` |
| Reindex | `pnpm typesense:reindex` (or `make typesense-reindex`) |
| Collection | `products` (storeId facet, name/description query) |
| Fail-open | Any Typesense error → Postgres ILIKE |


> Faltu search uses a three-engine architecture: **Typesense** for product/store search (sub-20ms p99), **OpenSearch**
> for log analytics and support ticket search, and a **Qwen2 two-tower semantic model** with HNSW ANN index for natural
> language query understanding. This hybrid approach follows Uber Eats' semantic search, Zepto's Mixture-of-Experts
> ranking, and the industry shift away from Elasticsearch for product search.

**Last Updated:** 2026-07-21

---

## Current implementation (2026-10)

What is **live now** — the rest of this doc is target design:

| Surface | Endpoint / code | Behavior |
| --- | --- | --- |
| Store-scoped search | `GET /catalog/search?storeId=&q=` | Per-store products + categories; `inStock`, `brand`; Typesense when configured, PG fallback |
| Cross-store search | `GET /catalog/search/global` (auth, `searchGlobalProducts`) | `mode=food\|grocery` picks the store pool (`cuisine != null` / `= null`); relevance ranking (exact > prefix > token > fuzzy, OOS demoted), `total` exact, store hits capped at 8, empty `q` returns stores only |
| Engine | `searchTypesenseGlobal` / PG path in `service.ts` | Typesense opt-in (`TYPESENSE_URL`, flag `typesense_search`) with fail-open to PG; PG ranks ≤10k rows in memory (`GLOBAL_PG_WINDOW` — upgrade to SQL/Typesense ranking when pools outgrow it) |
| Typo tolerance | `packages/utils/src/search.ts` | Shared `correctQuery`/`COMMON_MISSPELLINGS` + `fuzzyMatch` applied client-side (buyer-mobile, buyer-web) before fetch; server-side fuzzy covers the rest |
| Clients | buyer-mobile `SearchContext`, buyer-web `SearchPage` | Both call `searchGlobal` with server-side filters (`category/brand/inStock/sort/maxPricePaisa`); budget parsed from intent (`budgetPaisa`) |

Not built (out of scope for this round): semantic/RRF fusion, OpenSearch product index, voice ASR
(mobile), Hindi/Bhojpuri lexicon, trending/personalized ranking — sections below describe the target
design only.

---

## Architecture Overview

```
Catalog Service (PostgreSQL)
    │
    ├─ CDC → Redpanda (catalog.product.updated, catalog.store.updated)
    │
    ├────────────────┬────────────────┐
    ▼                ▼                ▼
Typesense         OpenSearch      Semantic Indexer
Indexer           Indexer         (Qwen2 embeddings)
(Product/store)   (Logs, tickets) (HNSW ANN index)
    │                │                │
    ▼                ▼                ▼
Search API (:3010)  Search API    Embedding API
    │                │                │
    └────────────────┼────────────────┘
                    ▼
            Hybrid Search Fusion
            RRF(k=60): BM25 + Vector ANN
                    │
                    ▼
            Product Assortment Service
            (authoritative inventory/pricing at query time)
```

### Engine Selection Rationale

| Engine                | Use Case                             | Why Not Elasticsearch                                                                                       |
| --------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| **Typesense** (Rust)  | Product catalog, store search        | ~20ms vs ~50ms p99. Built-in typo tolerance. 256MB min RAM vs 1-8GB. No JVM. Apache-licensed single binary. |
| **OpenSearch** (Java) | Log analytics, support ticket search | Apache 2.0 license (avoid ES BSL/SSPL). ELK ecosystem compatible. Mature log analytics.                     |
| **Qwen2 + HNSW**      | Semantic query understanding         | LLM embeddings capture intent beyond keyword matching. Two-tower model serves multi-vertical search.        |

### Index Strategy: Approximation → Ground Truth

```
Typesense Index (near-real-time, <60s lag) → Product Assortment Service (authoritative, query-time)
```

The index carries inventory/pricing within seconds of lag. The authoritative resolution happens at query time against
the live service (see Serviceability service for coverage, Inventory service for stock, Dynamic Pricing for surge).

---

## Query Flow

```
User Query ("pizza near me under ₹200")
    │
    ▼
Query Classification Layer (QCL)
    ├─ Llama 3-8B / Qwen2 fine-tuned on query logs
    ├─ Classifies: navigational ("dominos sector 29") vs exploratory ("quick dinner ideas")
    └─ Routes to appropriate retrieval strategy
    │
    ▼
Dual Retrieval:
    ├─ Lexical (Typesense BM25) ── exact match, typo-tolerant, geo-filtered
    │     GET /collections/products/documents search
    │     ?q=pizza
    │     &filter_by=store_id:=store_abc && in_stock:=true
    │     &sort_by=_text_match:desc
    │
    └─ Semantic (Qwen2 embeddings → HNSW ANN) ── intent matching, natural language
          POST /embeddings/search
          { "query": "pizza near me under ₹200", "k": 50 }
    │
    ▼
Hybrid Fusion (RRF, k=60)
    ├─ BM25 score rank + Vector score rank → Reciprocal Rank Fusion
    └─ Configurable weights per query type (navigational: 70% lexical, exploratory: 60% semantic)
    │
    ▼
Primary Ranking (Mixture of Experts)
    ├─ Learned gating mechanism per user cohort
    ├─ Signals: relevance, rating, popularity, stock availability, surge multiplier
    └─ Dynamic weight adaptation per cohort
    │
    ▼
Product Assortment Resolution
    ├─ Resolve authoritative inventory (in_stock, price) from live services
    ├─ Apply post-ranking rules (ops-configured boosts/deboosts)
    └─ Return ranked results
```

---

## Typesense Schema

### Products Collection

```json
{
  "name": "products",
  "fields": [
    { "name": "product_id", "type": "string" },
    { "name": "store_id", "type": "string" },
    { "name": "city", "type": "string" },
    { "name": "name", "type": "string" },
    { "name": "description", "type": "string" },
    { "name": "category", "type": "string" },
    { "name": "cuisine_tags", "type": "string[]" },
    { "name": "price", "type": "int32" },
    { "name": "in_stock", "type": "bool" },
    { "name": "rating", "type": "float" },
    { "name": "location", "type": "geopoint" },
    { "name": "embedding", "type": "float[]", "embed": {
      "from": ["name", "description", "category"],
      "model_config": { "model_name": "ts/e5-small" }
    }]
  },
  "default_sorting_field": "rating"
}
```

### Stores Collection

```json
{
  "name": "stores",
  "fields": [
    { "name": "store_id", "type": "string" },
    { "name": "city", "type": "string" },
    { "name": "name", "type": "string" },
    { "name": "cuisine", "type": "string" },
    { "name": "rating", "type": "float" },
    { "name": "price_range", "type": "string" },
    { "name": "is_open", "type": "bool" },
    { "name": "avg_prep_time", "type": "int32" },
    { "name": "location", "type": "geopoint" },
    { "name": "delivery_radius_km", "type": "int32" }
  ]
}
```

---

## Query Examples

### Pattern 1: "Pizza Near Me" (Typesense)

```json
GET /collections/products/documents/search
{
  "q": "pizza",
  "query_by": "name,description",
  "filter_by": "cuisine_tags:=[pizza] && in_stock:=true",
  "sort_by": "_text_match:desc,rating:desc",
  "geo_location": "location(28.4595, 77.0266, 5 km)"
}
```

### Pattern 2: Semantic Search (Qwen2 Embeddings)

```typescript
// 1. Encode query to embedding
const queryEmbedding = await embed.encode('pizza near me under ₹200', {
  dimensions: 256, // MRL: variable-size, 256-dim sufficient
  quantization: 'scalar_7bit',
});

// 2. ANN search via HNSW index
const semanticResults = await hnswIndex.search(queryEmbedding, {
  k: 50,
  efSearch: 200, // reduced from 1200 → 200: 34% latency reduction
});

// 3. Fusion with BM25 results
const hybridResults = reciprocalRankFusion(bm25Results, semanticResults, { k: 60 });
```

### Pattern 3: Hybrid Search Fusion

```
query → Typesense BM25  ─┐
                          ├─ RRF(k=60) fusion → ranked results
query → Qwen2 HNSW ANN   ─┘
```

Implementation uses reciprocal rank fusion where each document's score is `1 / (k + rank)` per engine, summed across
both engines.

---

## Semantic Embedding Pipeline

### Two-Tower Model (Uber Eats / Zepto pattern)

```
Query Tower                          Document Tower
    │                                      │
    ▼                                      ▼
Qwen2 (fine-tuned)                  Qwen2 (fine-tuned)
    │                                      │
    ▼                                      ▼
Multi-hash embeddings                Multi-hash embeddings
(128-1536 dim, MRL)                  (128-1536 dim, MRL)
    │                                      │
    ▼                                      ▼
7-bit scalar quantization           7-bit scalar quantization
    │                                      │
    ▼                                      ▼
HNSW ANN Index                      Document Store
(blue/green columns)                 (PostgreSQL)
```

### Index Refresh Strategy

| Index                    | Refresh       | Method                                                              |
| ------------------------ | ------------- | ------------------------------------------------------------------- |
| Typesense products       | Real-time CDC | Redpanda consumer applies changes within 60s                        |
| Typesense stores         | Real-time CDC | Redpanda consumer applies changes within 60s                        |
| Full reindex (TypeSense) | Daily, 3 AM   | Snapshot PostgreSQL → bulk import                                   |
| HNSW ANN index           | Biweekly      | Full rebuild from embeddings with automated quality gates           |
| Blue/green ANN columns   | On rebuild    | Build new index column while old serves traffic, swap on completion |

---

## Index Lifecycle

| Index           | Engine           | Refresh Interval | Reindex Schedule         | Retention         |
| --------------- | ---------------- | ---------------- | ------------------------ | ----------------- |
| Products        | Typesense        | 60s (CDC)        | Daily (full)             | Permanent         |
| Stores          | Typesense        | 60s (CDC)        | Daily (full)             | Permanent         |
| Autocomplete    | Typesense        | 60s (CDC)        | Daily (full)             | Permanent         |
| ANN embeddings  | HNSW (in-memory) | Biweekly         | Biweekly (quality gated) | Permanent         |
| Support tickets | OpenSearch       | 30s              | Real-time                | 90 days           |
| Logs            | OpenSearch       | 10s              | Real-time                | 30d hot, 90d cold |

---

## OpenSearch Schema

### Support Tickets Index

```json
{
  "index_patterns": ["support-tickets-*"],
  "template": {
    "settings": {
      "number_of_shards": 2,
      "number_of_replicas": 1,
      "refresh_interval": "30s"
    },
    "mappings": {
      "properties": {
        "ticket_id": { "type": "keyword" },
        "status": { "type": "keyword" },
        "category": { "type": "keyword" },
        "severity": { "type": "keyword" },
        "assigned_agent": { "type": "keyword" },
        "subject": { "type": "text", "analyzer": "standard" },
        "description": { "type": "text", "analyzer": "standard" },
        "resolution": { "type": "text", "analyzer": "standard" },
        "created_at": { "type": "date" },
        "resolved_at": { "type": "date" },
        "customer_phone": { "type": "keyword" },
        "order_id": { "type": "keyword" },
        "tags": { "type": "keyword" }
      }
    }
  }
}
```

### Service Logs Data Stream

```json
{
  "index_patterns": ["logs-*"],
  "data_stream": {},
  "template": {
    "settings": {
      "number_of_shards": 1,
      "number_of_replicas": 1
    },
    "mappings": {
      "properties": {
        "@timestamp": { "type": "date" },
        "service": { "type": "keyword" },
        "level": { "type": "keyword" },
        "message": { "type": "text" },
        "trace_id": { "type": "keyword" },
        "correlation_id": { "type": "keyword" },
        "error_code": { "type": "keyword" },
        "duration_ms": { "type": "integer" },
        "host": { "type": "keyword" },
        "environment": { "type": "keyword" }
      }
    }
  }
}
```

---

## Search Relevance Measurement

Search quality is measured via offline metrics (judgment lists) and online metrics (user behavior).

### Offline Metrics

| Metric      | Target  | Method                                         | Frequency |
| ----------- | ------- | ---------------------------------------------- | --------- |
| NDCG@10     | > 0.85  | Pooled judgment list (3 raters per query)      | Weekly    |
| Precision@5 | > 0.90  | Top-5 results contain relevant item            | Weekly    |
| Recall@20   | > 0.95  | Relevant items in top-20 out of total relevant | Weekly    |
| MRR         | > 0.92  | Mean reciprocal rank of first relevant result  | Weekly    |

### Online Metrics

| Metric                | Target  | Source              | Frequency |
| --------------------- | ------- | ------------------- | --------- |
| Click-through rate    | > 35%   | Search analytics    | Daily     |
| Zero-result rate      | < 3%    | Search analytics    | Daily     |
| Add-to-cart after search | > 15% | Order funnel        | Daily     |
| Abandonment after search | < 20% | Session funnel      | Daily     |
| Result position of first add | < 3 | Click tracking     | Daily     |

### Judgment List Format

```json
{
  "query": "pizza",
  "results": [
    { "product_id": "prod_001", "relevance": 3 },
    { "product_id": "prod_002", "relevance": 2 },
    { "product_id": "prod_003", "relevance": 1 },
    { "product_id": "prod_004", "relevance": 0 }
  ]
}
```

Relevance scale: 3 = perfect, 2 = good, 1 = marginal, 0 = irrelevant.

---

## Search Evaluation & A/B Testing

Changes to ranking, query classification, or RRF weights are evaluated via controlled experiments.

### Offline Gate (PR Time)

```bash
# Run judgment list evaluation against new model
pnpm eco search:eval --model baseline --candidate candidate-v2
# Output: NDCG@10, Precision@5, Recall@20 for both
# Merge gate: candidate must match or exceed baseline on all metrics
```

### Online Gate (A/B Test)

| Variant | Traffic Share | Duration | Primary Metric | Success Criteria |
| ------- | ------------- | -------- | -------------- | ---------------- |
| Control | 50%           | —        | Baseline       | —                |
| Candidate | 50%         | 7 days   | CTR, add-to-cart rate | Statistically significant improvement at α=0.05 |

1. Ship candidate model behind feature flag
2. Split traffic 50/50 via Experiment Service (`useExperiment('search_ranking_v2')`)
3. Run for 7 days (minimum 10K queries per variant)
4. Compare CTR, add-to-cart rate, zero-result rate
5. If candidate wins → roll out to 100%; if no winner → keep baseline

---

## Synonym Dictionary

Controlled vocabulary for resolving common query variations. Stored in Search Service config, loaded at startup.

```json
{
  "synonyms": {
    "beverages": ["drinks", "cold drinks", "soft drinks"],
    "chips": ["crisps", "namkeen", "snacks"],
    "curd": ["yogurt", "dahi"],
    "ghee": ["clarified butter"],
    "paneer": ["cottage cheese"],
    "roti": ["chapati", "phulka"],
    "sub": ["sandwich", "submarine"],
    "sweets": ["mithai", "dessert"],
    "paratha": ["stuffed bread", "parantha"],
    "noodles": ["chow mein", "instant noodles", "ramen"]
  }
}
```

Synonyms are applied at query time: Typesense `q` parameter is expanded to include all synonyms via OR logic. The
dictionary is versioned and reviewed monthly against search analytics to detect emerging terms.

---

## Search Analytics Pipeline

Every search query is logged for relevance measurement, trending detection, and zero-result analysis.

```mermaid
graph LR
    A[Search API] --> B[Redpanda: search.query]
    B --> C[ClickHouse / ScyllaDB]
    C --> D[Trending Dashboard]
    C --> E[Zero-Result Report]
    C --> F[Synonym Gap Detector]
    C --> G[NDCG Pipeline]
```

### Events

| Event | Properties | Purpose |
|-------|------------|---------|
| `search:query` | `query`, `result_count`, `latency_ms`, `engine` (typesense/semantic/hybrid) | Volume, latency, zero-result |
| `search:click` | `query`, `product_id`, `position`, `engine` | CTR, position bias |
| `search:add_to_cart` | `query`, `product_id`, `position` | Conversion attribution |
| `search:zero_result` | `query`, `location`, `category` | Gap analysis |

### Zero-Result Handling

| Rate | Action |
|------|--------|
| < 3% | Normal |
| 3-5% | Slack alert to Search team |
| > 5% | PagerDuty — likely index corruption or CDC failure |
| Per-query | If same query returns zero results 10× in 1h → auto-add to synonym review queue |

---

## Performance Targets

| Metric                | Typesense           | OpenSearch         | Semantic (HNSW)       |
| --------------------- | ------------------- | ------------------ | --------------------- |
| p50 query latency     | < 10ms              | < 30ms             | < 20ms                |
| p95 query latency     | < 20ms              | < 100ms            | < 50ms                |
| p99 query latency     | < 50ms              | < 200ms            | < 100ms               |
| Index freshness (CDC) | < 60s               | < 60s              | Biweekly              |
| Write throughput      | 10K docs/s per node | 5K docs/s per node | N/A                   |
| Min RAM per node      | 256MB               | 1GB                | 2GB (in-memory index) |

---

## Failure Modes

| Failure                 | Impact                      | Mitigation                                                             |
| ----------------------- | --------------------------- | ---------------------------------------------------------------------- |
| Typesense node failure  | Partial product search      | Replica nodes take over. Multi-node cluster with replication.          |
| OpenSearch node failure | Logs/ticket search degraded | Replica shards take over. Minimum 2 replicas.                          |
| ANN index unavailable   | Semantic search degraded    | Fall back to Typesense-only BM25 search. Graceful degradation.         |
| CDC lag > 60s           | Stale search results        | Circuit breaker: if lag > 5 min, fall back to PostgreSQL `LIKE` query. |
| Index corruption        | Zero search results         | Snapshot-based recovery from S3. RPO: 1h.                              |
