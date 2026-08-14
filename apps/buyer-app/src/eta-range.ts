/**
 * S1.1 — ETA range instead of a single "10 min" promise.
 * Backend contract: tracking payload carries `{ etaMin, etaMax }` minutes.
 * UI renders a range so a late delivery never contradicts the promise.
 */
export interface EtaRange {
  etaMin: number | null;
  etaMax: number | null;
}

export function etaRangeLabel(eta: EtaRange): string {
  const { etaMin, etaMax } = eta;
  if (etaMin == null && etaMax == null) return '—';
  if (etaMin != null && etaMax != null) {
    if (etaMin > etaMax) throw new Error(`etaMin ${etaMin} > etaMax ${etaMax}`);
    return etaMin === etaMax ? `${etaMin} min` : `${etaMin}–${etaMax} min`;
  }
  return `${(etaMin ?? etaMax)} min`;
}
