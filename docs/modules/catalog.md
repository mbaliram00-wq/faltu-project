# Catalog Module

**Last Updated:** 2026-07-25  
**Status: Partial** — store/product read + Postgres search; Typesense Planned  
**Package:** `@faltu/modules/catalog` · **Path:** `packages/modules/catalog`

---

## Fit in Stage 1

| Endpoint | Behavior |
| --- | --- |
| `GET /stores` | List stores (cap 100); Stage 18 optional `rating` |
| `GET /stores/:storeId` | Store profile + optional `rating` `{ average, count }` |
| `GET /stores/:storeId/products` | Products; optional `?q=` / `?category=` / Stage 35 `?inStock=`; Stage 24 `available` |
| `GET /stores/:storeId/recommendations` | "You may also like": `?productId=` → co-purchase (buyers of X also bought…) backfilled by popularity; no `productId` → store best-sellers by units sold. `?limit=` 1–20 (default 5) |
| `GET /catalog/search?storeId=&q=` | Same search; `{ backend, products, categories }` + stock + Stage 35 `inStock` |

| `backend` | When |
| --- | --- |
| `typesense` | `TYPESENSE_URL` set, query non-empty, Typesense healthy |
| `postgres` | Default / fallback / empty query (full list) |

```bash
make typesense-up
# export TYPESENSE_URL=http://localhost:8108 TYPESENSE_API_KEY=xyz
make typesense-reindex
# restart monolith with TYPESENSE_URL in .env
```

Target multi-engine design: [SEARCH_ARCHITECTURE.md](../SEARCH_ARCHITECTURE.md).
