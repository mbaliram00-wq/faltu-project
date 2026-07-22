# Search Architecture Split — R2

> **Status:** Design proposal **Priority:** MEDIUM — enables full-text search without contending with catalog writes
> **Infrastructure delta:** New `@faltu/search-service` microservice **Last Updated:** 2026-07-17

## Problem

The Catalog service handles both:

1. CRUD operations (stores, products, categories, inventory)
2. Product listing (with no search — just basic pagination)

There is no search endpoint for the buyer app. Product discovery is limited to browsing stores and categories.
Separating search into its own service enables:

- Full-text search with ranking
- Fuzzy matching (typo-tolerant)
- Stock-aware results (hide out-of-stock)
- Independent scaling (search gets more traffic than catalog CRUD)

## Design: Dedicated Search Service

### Architecture

```text
┌──────────────┐     ┌──────────────────────┐     ┌──────────────────────┐
│  Buyer App   │────►│  API Gateway          │────►│  Search Service      │
│              │     │  /api/search/*        │     │  (Port 3010)         │
│              │     │                       │     │                      │
│              │     │                       │     │  Typesense (product) │
│              │     │                       │     │  + Qwen2 semantic   │
│              │     │                       │     │  + OpenSearch (logs) │
└──────────────┘     └──────────────────────┘     └──────────────────────┘
                                                           │
                                                           │ CDC from
                                                           ▼
                                                  ┌──────────────────┐
                                                  │  Product table   │
                                                  │  (PostgreSQL)    │
                                                  └──────────────────┘
```

### Search Features (Phase 1)

| Feature          | Implementation                                            |
| ---------------- | --------------------------------------------------------- |
| Full-text search | Typesense BM25 on product name + description + category   |
| Fuzzy matching   | Built-in Typesense typo tolerance (best-in-class)         |
| Stock-aware      | Filter by `in_stock` field synced via CDC from PostgreSQL |
| Store-filtered   | `storeId` filter required (hyperlocal invariant)          |
| Category facets  | Typesense facet counts                                    |
| Pagination       | Cursor-based (stable results as inventory changes)        |
| Ranking          | `_text_match` + rating + popularity                       |
| Geo-filtering    | Native Typesense geopoint filtering                       |

### Search Features (Phase 2)

| Feature              | Implementation                                                     |
| -------------------- | ------------------------------------------------------------------ |
| Semantic search      | Qwen2 two-tower embeddings → HNSW ANN index → RRF fusion with BM25 |
| Query classification | Llama 3-8B fine-tuned on query logs (Zepto QCL pattern)            |
| Personalization      | Boost results based on user's recent orders via Mixture of Experts |
| Trending             | Boost results based on recent order velocity                       |

### Migration Path

1. Create `apps/backend/search/` with search endpoints (Typesense + semantic)
2. Deploy Typesense cluster (3 nodes in production per city)
3. Configure CDC pipeline: PostgreSQL → Redpanda → Typesense indexer
4. Deploy OpenSearch cluster for log analytics
5. Train Qwen2 two-tower model on query logs → deploy embedding service + HNSW ANN index
6. Create RTK Query endpoints in `@faltu/api`
7. Migrate buyer app to use search endpoint instead of category browsing
8. Keep catalog service unchanged (no regressions)

### Blast Radius

| Affected                           | Impact                                                   |
| ---------------------------------- | -------------------------------------------------------- |
| `apps/backend/search/` (new)       | New microservice on port 3010                            |
| `@faltu/api`                       | New search endpoint definitions                          |
| `packages/db/prisma/schema.prisma` | No schema changes (search is external to PostgreSQL)     |
| `apps/buyer-app`                   | Use new search endpoint for product discovery            |
| API Gateway                        | Route `/api/search/*` to search service                  |
| Catalog service                    | No changes (search reads via CDC, not from same DB path) |
| Infrastructure                     | New Typesense + OpenSearch + embedding service clusters  |
