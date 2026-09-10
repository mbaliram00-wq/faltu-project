/**
 * S1.5 — Search screen view-model.
 * Two modes (declared in screens.ts: SearchMode = 'restaurants' | 'dishes').
 * Pure; the consumer renders suggestions and routes on id. Debounce timing is
 * the consumer's responsibility; this module guarantees idempotent outputs.
 */

export interface SearchSuggestion {
  id: string;
  label: string;
  kind: 'restaurant' | 'dish';
}

export interface SearchScreen {
  query: string;
  /** Stable status text the consumer must wrap in `role="status" aria-atomic`. */
  statusText: string;
  suggestions: SearchSuggestion[];
  hasResults: boolean;
}

export interface SearchHit {
  id: string;
  name: string;
}

const MIN_QUERY = 2;

export function searchScreen(
  mode: 'restaurants' | 'dishes',
  query: string,
  hits: SearchHit[],
): SearchScreen {
  const q = query.trim();
  if (q.length < MIN_QUERY) {
    return {
      query: q,
      statusText: 'Type to search',
      suggestions: [],
      hasResults: false,
    };
  }
  if (hits.length === 0) {
    return {
      query: q,
      statusText: `No ${mode} found for "${q}"`,
      suggestions: [],
      hasResults: false,
    };
  }
  return {
    query: q,
    statusText: `${hits.length} ${mode} found`,
    suggestions: hits.map((h) => ({ id: h.id, label: h.name, kind: mode === 'restaurants' ? 'restaurant' : 'dish' })),
    hasResults: true,
  };
}

/** Debounce hint (ms) for the input; one-liner, no library. */
export const SEARCH_DEBOUNCE_MS = 250;
