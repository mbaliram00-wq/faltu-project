/**
 * Exact per-outlet delivery state for global buyer search.
 *
 * A city-anchor or mismatched-store response is not proof that the requested
 * outlet can serve the buyer's pin. Missing/failed results stay unknown.
 */
export type SearchOutletAvailability = 'available' | 'unavailable' | 'unknown' | 'checking';

export interface SearchOutletServiceabilityResult {
  scope?: 'store' | 'city';
  hits?: {
    storeId?: string | null;
    serviceable?: boolean;
  }[];
}

export function resolveSearchOutletAvailability(
  result: SearchOutletServiceabilityResult,
  storeId: string,
): Exclude<SearchOutletAvailability, 'checking'> {
  if (result.scope !== 'store') return 'unknown';
  const hit = result.hits?.find((candidate) => candidate.storeId === storeId);
  if (!hit || typeof hit.serviceable !== 'boolean') return 'unknown';
  return hit.serviceable ? 'available' : 'unavailable';
}

export function searchOutletAvailabilityFor(
  states: Record<string, SearchOutletAvailability>,
  storeId: string | null | undefined,
  hasPin: boolean,
): SearchOutletAvailability {
  if (!hasPin || !storeId) return 'unknown';
  return states[String(storeId)] ?? 'checking';
}
