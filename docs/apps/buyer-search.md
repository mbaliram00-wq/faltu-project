# Buyer search — audit

**Status:** Partial

## 1. Current architecture

```
Home search row → tab `search` / SearchStack.searchMain
SearchProvider (debounce 250ms, reqId stale-guard, PAGE_SIZE 20)
  → api.searchCatalog(storeId, { q, category, limit, offset })
SearchScreen: parseSearchIntent (budget/diet/meal) → client filter
            + FiltersSheet + ProductCard + RestaurantCard name-match
useAI.suggest → POST /ai/suggest on submit only (empty fallback)
```

No Firestore. Catalog is Prisma via monolith. One search stack for Food and Grocery (placeholder/config only).

## 2–3. Problems

| Sev | Issue | Evidence |
|---|---|---|
| P0 | `clear()` wipes recents | SearchContext.tsx `clearRecentSearches` on X |
| P0 | Recents saved every debounce tick | `addRecentSearch` inside 250ms timeout — "m","mi","mil" |
| P0 | Results list `maxHeight: 55%` | SearchScreen nested/clipped list |
| P0 | `routeQuery` calls `setQuery` + `refresh` | double fetch, race |
| P1 | Search `storeId` = first `listStores()`, not Home pin | SearchContext `loadStores` independent of Home/Service |
| P1 | Lexicon English-only | `search-intent.ts` — no chawal/चावल/doodh |
| P1 | X vs idle states muddled | empty query shows "Searching…" |
| P1 | Unavailable items not demoted | relevance sort is no-op |
| P2 | LLM text shown as status, can look like price advice | submit `suggest()` |
| P2 | No shopping-list parse | "2 kilo chawal aur 1 litre tel" |
| P3 | RankingEngine / personalization | no conversion signals in client |

## 4. Recommended architecture (reuse, don't fork)

Keep **one** SearchProvider + parseSearchIntent. Food vs Grocery = ranking sections + placeholder, not two screens.

Deferred (no backend): RankingEngine, PersonalizationProvider, voice ASR, image search.

## 5. Files to change

`search-intent.ts` (+ tests), `SearchContext.tsx`, `SearchScreen.tsx`, `applyFilters.ts`, `App.tsx` (provider order).

## 6. Risks

Moving SearchProvider under Service/Catalog. Recents persistence key unchanged. Synonym map is small — misspellings beyond the table still need catalog fuzzy search (server).
