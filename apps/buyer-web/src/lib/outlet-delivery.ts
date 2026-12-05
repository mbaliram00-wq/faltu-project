export type OutletDelivery = {
  state: 'available' | 'unavailable' | 'unknown' | 'checking';
  openNow: boolean | null;
  etaMinutes: number | null;
};

export function unknownOutletDelivery(): OutletDelivery {
  return { state: 'unknown', openNow: null, etaMinutes: null };
}

/** City fallback, missing or duplicate outlet hits cannot confirm a restaurant promise. */
export function resolveOutletDelivery(
  result: { scope: string; hits: readonly { storeId: string | null; serviceable: boolean; openNow: boolean; etaMinutes: number | null }[] },
  storeId: string,
): OutletDelivery {
  if (!storeId || result.scope !== 'store' || !Array.isArray(result.hits)) return unknownOutletDelivery();
  const matches = result.hits.filter((hit) => hit.storeId === storeId);
  const hit = matches[0];
  if (matches.length !== 1 || !hit || typeof hit.serviceable !== 'boolean' || typeof hit.openNow !== 'boolean') return unknownOutletDelivery();
  const available = hit.serviceable && hit.openNow;
  const eta = hit.etaMinutes;
  return {
    state: available ? 'available' : 'unavailable',
    openNow: hit.openNow,
    etaMinutes: available && typeof eta === 'number' && Number.isFinite(eta) && eta > 0 ? eta : null,
  };
}
