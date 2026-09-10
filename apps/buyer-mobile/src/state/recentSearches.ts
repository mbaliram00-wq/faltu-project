/**
 * RecentSearches — recent search queries with AsyncStorage persistence.
 * Survives cold starts.
 *
 * **Status:** Implemented (P0)
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'faltu_recent_searches';
const MAX = 10;
let _searches: string[] = [];
let _loaded = false;

export async function loadRecentSearches(): Promise<string[]> {
  if (_loaded) return _searches;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) _searches = JSON.parse(raw);
  } catch { /* corrupt — ignore */ }
  _loaded = true;
  return _searches;
}

export function getRecentSearches(): string[] {
  return _searches;
}

export async function addRecentSearch(query: string): Promise<string[]> {
  if (!query.trim()) return _searches;
  const trimmed = query.trim();
  _searches = [trimmed, ..._searches.filter((q) => q !== trimmed)].slice(0, MAX);
  try { await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(_searches)); } catch { /* best effort */ }
  return _searches;
}

export async function clearRecentSearches(): Promise<void> {
  _searches = [];
  try { await AsyncStorage.removeItem(STORAGE_KEY); } catch { /* best effort */ }
}
