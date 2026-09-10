/**
 * Store picker view-model — picks the best store for the Home / Search screen.
 * Feeds `reorder-card.ts` (last store), `cart-stepper.ts` (stock limit per
 * store), and `eta-range.ts` (ETA per store). No fetch; pure filter + sort.
 */

export interface StoreCandidate {
  id: string;
  name: string;
  isOpen: boolean;
  /** Distance in km from the buyer's current location. */
  distanceKm: number;
  /** Best-case ETA in minutes; null = unknown. */
  etaMin: number | null;
}

export interface StorePickerResult {
  storeId: string | null;
  stores: StoreCandidate[];
  /** Stable live-region copy. */
  statusText: string;
}

const MAX_DISTANCE_KM = 5;
const MAX_ETA_MIN = 20;

export function storePicker(
  stores: StoreCandidate[],
  opts: { maxDistanceKm?: number; maxEtaMin?: number } = {},
): StorePickerResult {
  const maxDist = opts.maxDistanceKm ?? MAX_DISTANCE_KM;
  const maxEta = opts.maxEtaMin ?? MAX_ETA_MIN;
  const eligible = stores.filter(
    (s) => s.isOpen && s.distanceKm <= maxDist && (s.etaMin == null || s.etaMin <= maxEta),
  );
  const sorted = [...eligible].sort((a, b) => {
    const aEta = a.etaMin ?? Infinity;
    const bEta = b.etaMin ?? Infinity;
    if (aEta !== bEta) return aEta - bEta;
    return a.distanceKm - b.distanceKm;
  });
  if (sorted.length === 0) {
    return { storeId: null, stores: [], statusText: 'No open stores nearby' };
  }
  return {
    storeId: sorted[0]!.id,
    stores: sorted,
    statusText: sorted.length === 1 ? '1 store open nearby' : `${sorted.length} stores open nearby`,
  };
}
