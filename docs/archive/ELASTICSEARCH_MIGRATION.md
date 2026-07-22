# Search Migration — From PostgreSQL tsvector to Multi-Engine

> Migrating product and store search from PostgreSQL `tsvector` + `pg_trgm` to **Typesense** (product search) +
> **OpenSearch** (log analytics) + **Qwen2 semantic embeddings** (natural language understanding). This replaces the
> previously planned Elasticsearch migration — Typesense provides lower latency (~20ms p99 vs ~50ms), simpler ops
> (single Rust binary vs JVM cluster), and built-in typo tolerance.

**Last Updated:** 2026-07-17

## Current State (PostgreSQL tsvector)

```sql
-- Current search implementation
CREATE INDEX products_search_idx ON products USING GIN(search_vector);
SELECT * FROM products
WHERE search_vector @@ plainto_tsquery('english', 'pizza')
AND store_id IN (SELECT id FROM stores WHERE ST_DWithin(location, $point, $radius));
```

**Problems:**

- No geo-spatial indexing — `ST_DWithin` is a full table scan on `stores`.
- No relevance scoring — `ts_rank` is basic compared to Elasticsearch's `function_score`.
- No autocomplete — `pg_trgm` `LIKE` queries are slow at scale.
- No city-level sharding — all queries scan entire table.
- Single point of failure — PostgreSQL outage = no search.

## Target State — Multi-Engine Search

### Architecture

```
PostgreSQL Catalog
    │
    └─ CDC → Redpanda (catalog.product.updated, catalog.store.updated)
           │
           ├──► Typesense Indexer → Products + Stores collections
           │
            ├──► Search Service (Embedding API) → Qwen2 → HNSW ANN index
           │
           └──► OpenSearch Indexer → Logs + Support tickets
                    │
                    ▼
           Search API (:3010) — Hybrid Fusion (RRF)
```

### Typesense Query (product search)

```json
GET /collections/products/documents/search
{
  "q": "pizza",
  "query_by": "name,description",
  "filter_by": "in_stock:=true",
  "sort_by": "_text_match:desc,rating:desc",
  "geo_location": "location(28.4595, 77.0266, 5 km)"
}
```

## Migration Steps

### Step 1: Provision Search Infrastructure

| Engine         | Dev                  | Staging              | Production (per city)          |
| -------------- | -------------------- | -------------------- | ------------------------------ |
| Typesense      | 1 node (256MB)       | 2 nodes (512MB)      | 3 nodes (2GB SSD each)         |
| OpenSearch     | 1 node (1GB)         | 2 nodes (2GB)        | 3 nodes (8GB SSD each)         |
| HNSW ANN index | In-memory (dev only) | In-memory + snapshot | In-memory + blue/green columns |

### Step 2: CDC Pipeline

```
PostgreSQL (Catalog Service)
    │
    ├─ wal2json or pgoutput plugin → captures INSERT/UPDATE/DELETE
    │
    ▼
Debezium (CDC connector)
    │
    ├─ Publishes change events to Redpanda topics
    │     ├─ catalog.products
    │     └─ catalog.stores
    │
    ▼
Redpanda
    │
    ├─ Products topic (partitioned by store_id)
    └─ Stores topic (partitioned by city)
          │
          ├──► Typesense Indexer
          │     ├─ Transforms CDC event → Typesense document
          │     └─ Bulk-imports (batch: 500, flush: 5s)
          │
          ├──► Search Service (Embedding API)
          │     ├─ Encodes product/store to Qwen2 embedding
          │     └─ Updates HNSW ANN index
          │
          └──► OpenSearch Indexer (logs/tickets only)
                └─ Bulk-indexes to OpenSearch
```

### Step 3: Dual-Run (Shadow Mode)

```
API Gateway → Search Service (:3010)
    │
    ├─ Query Typesense (primary)
    │
    ├─ Query PostgreSQL tsvector (shadow, async)
    │     └─ Log diff between results → used for validation
    │
    └─ Return Typesense results to client
```

Duration: 1 week. Monitor result quality, latency, and error rates.

### Step 4: Add Semantic Search

```
Search Service (:3010)
    │
    ├─ Hybrid Fusion: Typesense BM25 + Qwen2 HNSW ANN → RRF(k=60)
    │
    └─ Fallback: Typesense-only if ANN index unavailable
```

### Step 5: Cut Over PostgreSQL tsvector

```
Search Service (:3010) → Typesense + Semantic hybrid only

PostgreSQL tsvector index kept but not queried. Remove in next release cycle.
```

## Rollback Plan

```
If Typesense is unhealthy for > 5 minutes:
1. API Gateway detects health check failure
2. Routes search traffic to PostgreSQL tsvector fallback
3. Ops notified
4. When Typesense recovers, traffic shifts back gradually (10% → 50% → 100%)
```

## Performance Comparison

| Metric                       | PostgreSQL tsvector | Typesense            | OpenSearch             | Qwen2 HNSW        |
| ---------------------------- | ------------------- | -------------------- | ---------------------- | ----------------- |
| p50 query latency            | 80ms                | < 10ms               | < 30ms                 | < 20ms            |
| p95 query latency            | 350ms               | < 20ms               | < 100ms                | < 50ms            |
| p99 query latency            | 1200ms              | < 50ms               | < 200ms                | < 100ms           |
| Max throughput (single node) | ~500 QPS            | ~10,000 QPS          | ~5,000 QPS             | ~5,000 QPS        |
| Geo-filter accuracy          | Exact (ST_DWithin)  | Exact (geopoint)     | Approximate (BKD tree) | N/A               |
| Relevance scoring            | ts_rank (basic)     | _text_match + vector | function_score         | Cosine similarity |
| Typo tolerance               | pg_trgm (slow)      | Built-in (best)      | Fuzziness param        | N/A               |
| Autocomplete                 | pg_trgm LIKE (slow) | Prefix + suggest     | match_phrase_prefix    | N/A               |
| Index freshness              | Real-time           | < 60s (CDC)          | < 60s (CDC)            | Biweekly          |
| Min RAM per node             | Shared              | 256MB                | 1GB                    | 2GB               |
| License                      | PostgreSQL          | GPLv3                | Apache 2.0             | MIT               |
