# Buyer search — audit

**Status:** Partial

Cross-store search is implemented end-to-end (backend `GET /catalog/search/global`, buyer-mobile,
buyer-web). Voice input on mobile is implemented too (see [buyer-voice.md](buyer-voice.md)).
Unsupported by design (documented, not faked): Hindi/Bhojpuri/Hinglish
queries, trending/personalized ranking, semantic/RRF fusion.

## 1. Current architecture (2026-10 rework)

```
buyer-mobile
  SearchProvider (debounce 250ms, reqId stale-guard, PAGE_SIZE 20, context-owned filters)
    → api.searchGlobal({ q, mode, category, brand, inStock, sort, maxPricePaisa, limit, offset })
    → { backend, total, products (each with storeId), stores (q-scoped, cap 8), categories }
  typo fix: @faltu/utils/search correctQuery() before fetch; `corrected` hint ("Showing results for …")
  SearchScreen: intent (budget→maxPricePaisa, shopping list, meal time) → server params
              + FiltersSheet (sort/in-stock/price/single brand — server-side)
              + per-item storeId for cart add (useCartConflict 3rd arg) and favorites
              + grocery idle "Buy again" rail (recent orders × catalog)
  Store resolution (loadStores/storeId) DELETED — every result carries its own storeId.

buyer-web
  SearchPage: URL ?q= is the single fetch driver → store.searchProducts(q) → main.ts loadProducts()
    → /search path calls searchGlobal (mode from serviceMode; budget parsed in main.ts)
    → searchStores (q-scoped hits) rendered as Restaurants/Stores rail above the product grid
  FilterBar: sort + in-stock + category, server-side; veg filter removed (no veg column, list went empty)
  run()/NavBar: URL-only — the old double-fire (direct call + effect) is gone.
  StoreDetailPage reloads its catalog on every mount (shared `products` may hold search results).
```

One SearchProvider / one SearchPage for Food and Grocery — mode is a parameter (pool: food =
`cuisine != null`, grocery = `cuisine == null`), not a second screen.

## 2–3. Problems (fixed in the rework)

| Sev | Was | Now |
|---|---|---|
| P0 | `clear()` wiped recents | `clearQuery()` separate from `clear()` |
| P0 | Recents saved every debounce tick | `commitRecent()` on submit only |
| P0 | Results list `maxHeight: 55%` | full-height FlatList |
| P0 | `routeQuery` → `setQuery` + `refresh` double fetch | `setQuery` only |
| P1 | Search `storeId` = first `listStores()`, not Home pin | gone — cross-store search, no store pick |
| P1 | X vs idle states muddled | idle placeholder / buy-again rail / corrected hint |
| P1 | Unavailable items not demoted | server relevance demotes OOS |
| P2 | Budget filter client-side, broke pagination | `maxPricePaisa` server-side (exact total) |
| P2 | Cart add used selected store, not item's store | per-item `storeId` everywhere |

## 4. Still deferred (no backend / out of scope)

| Item | Why |
|---|---|
| Lexicon English-only (`search-intent.ts`) | needs curated Hindi/roman-Hindi lexicon + eval set |
| RankingEngine / personalization | no conversion signals wired |
| Semantic / hybrid fusion | SEARCH_ARCHITECTURE.md target design |
| LLM suggest on submit | `useAI.suggest` seam exists; product decision pending |

## 5. Key files

`apps/buyer-mobile/src/state/SearchContext.tsx`, `screens/SearchScreen.tsx`,
`components/FiltersSheet.tsx`, `utils/applyFilters.ts`, `hooks/useCartConflict.ts`,
`apps/buyer-web/src/components/SearchPage.tsx`, `ui/FilterBar.tsx`, `state/store.ts`,
`main.ts` (`loadProducts` / `searchProducts`),
`packages/modules/catalog/src/service.ts` (`searchGlobal`), `typesense.ts` (`searchTypesenseGlobal`),
`packages/utils/src/search.ts` (shared typo helpers).

## 6. Risks / ceilings

- PG global path loads ≤10k rows in memory for ranking (`GLOBAL_PG_WINDOW`) — upgrade path is SQL
  ordering or Typesense ranking when the pool outgrows it.
- Typo correction is a small table (`COMMON_MISSPELLINGS`) + `fuzzyMatch`; beyond the table the
  server's fuzzy search carries it.
- Store-detail menu and search share the `products` state — StoreDetailPage reloads on mount;
  treat any new surface reading `products` with the same care.
