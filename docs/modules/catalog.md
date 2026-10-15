# Catalog Module

**Last Updated:** 2026-10-03  
**Status: Partial** — store/product read + Postgres search (store-scoped and cross-store); Typesense opt-in live when `TYPESENSE_URL` set  
**Package:** `@faltu/modules/catalog` · **Path:** `packages/modules/catalog`

---

## Fit in Stage 1

| Endpoint | Behavior |
| --- | --- |
| `GET /stores` | List stores (cap 100); Stage 18 optional `rating` |
| `GET /stores/:storeId` | Store profile + optional `rating` `{ average, count }` |
| `GET /stores/:storeId/products` | Products; optional `?q=` / `?category=` / Stage 35 `?inStock=`; Stage 24 `available`. Dark store: `available === 0` omitted by default |
| `GET /stores/:storeId/recommendations` | "You may also like": `?productId=` → co-purchase (buyers of X also bought…) backfilled by popularity; no `productId` → store best-sellers by units sold. `?limit=` 1–20 (default 5) |
| `GET /catalog/search?storeId=&q=` | Store-scoped search; `{ backend, products, categories }` + stock + Stage 35 `inStock` |
| `GET /catalog/search/global` | Cross-store search (auth). `?mode=food\|grocery` (pool by `cuisine != null`), `q/category/brand/inStock/sort/minPricePaisa/maxPricePaisa/limit/offset` → `{ backend, total, products (each with storeId), stores (q-scoped, cap 8), categories }`. Relevance: exact > prefix > token > fuzzy, OOS demoted; PG path ranks in-memory over ≤10k-row window (`GLOBAL_PG_WINDOW`) |

| `backend` | When |
| --- | --- |
| `typesense` | `TYPESENSE_URL` set, query non-empty, Typesense healthy (both endpoints; global uses `searchTypesenseGlobal` with store-pool filter) |
| `postgres` | Default / fallback / empty query (full list) |

```bash
make typesense-up
# export TYPESENSE_URL=http://localhost:8108 TYPESENSE_API_KEY=xyz
make typesense-reindex
# restart monolith with TYPESENSE_URL in .env
```

Target multi-engine design: [SEARCH_ARCHITECTURE.md](../SEARCH_ARCHITECTURE.md).
