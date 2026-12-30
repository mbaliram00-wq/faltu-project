# Catalog Module

**Last Updated:** 2026-12-30
**Status: Partial** — store/product read + Postgres search (store-scoped and cross-store); Typesense opt-in live when `TYPESENSE_URL` set
**Package:** `@faltu/modules/catalog` · **Path:** `packages/modules/catalog`

---

## Fit in Stage 1

| Endpoint | Behavior |
| --- | --- |
| `GET /stores` | List stores (cap 100); Stage 18 optional `rating` |
| `GET /stores/:storeId` | Store profile + optional `rating` `{ average, count }` |
| `GET /stores/:storeId/support-cases/:id` | Returns the case with messages. Admin and support have access. The server checks partner ownership or active manager membership against the store saved on the case. It does not compare the URL store ID with that store. |
| `DELETE /stores/:storeId/support-cases/:id` | Same access as GET. The transaction locks the case. A linked refund blocks deletion with 409. Otherwise the database deletes the case and its messages together. |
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

## Store business hours — partner contract (read-only)

The `Store` profile exposes city-anchor fields only: `openLocal`, `closeLocal`, `timezone`, `openNow`, `isOpen`, `intakeMode`, `intakeResumeAt`. These are set by Faltu city operations and are **not** writable through any partner endpoint:

- `PATCH /stores/:storeId/outlet-info` — FSSAI number, bank details, name, location (partner/manager/admin).
- `PATCH /stores/:storeId/rush-hour` — rush-hour toggle (admin/ops only).
- `PATCH /stores/:storeId/staff/:id` — staff (manager/admin).
- `PATCH /stores/:storeId/categories/:name` — category config (partner/manager/admin).
- **No** `PATCH /stores/:storeId/business-hours` exists. `openLocal`/`closeLocal`/`timezone` are read-only.

The restaurant partner console therefore keeps the store-hours card read-only ("Set by Faltu city operations — contact support to change"). A future write surface should be:

```
PATCH /stores/:storeId/business-hours
Body: { openLocal: "HH:MM", closeLocal: "HH:MM", timezone: "IANA" }
Roles: partner (own store), manager, admin
```

Until then, any attempt to simulate a successful save is forbidden.
