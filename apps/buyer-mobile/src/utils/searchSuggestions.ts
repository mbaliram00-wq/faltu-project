/** Mode-scoped suggestions shown on the empty Discover screen. */
export type SearchSuggestionMode = 'food' | 'grocery';

export const SEARCH_TRENDING: Readonly<Record<SearchSuggestionMode, readonly string[]>> = {
  grocery: ['Milk', 'Bread', 'Eggs', 'Butter', 'Rice', 'Atta'],
  food: ['Biryani', 'Pizza', 'Burger', 'Dosa', 'Thali', 'Chinese'],
};

export function searchTrendingFor(mode: SearchSuggestionMode): readonly string[] {
  return SEARCH_TRENDING[mode];
}
