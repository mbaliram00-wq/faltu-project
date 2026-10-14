import type { Store, PromoCode } from '@faltu/api-client';

/**
 * Store fulfilment status derived from the store payload's city-anchor
 * fields (`GET /stores/:id`). Nulls mean "no anchor / unknown" — the UI must
 * show no promise rather than invent one (STORE_DETAILS.md).
 */
export interface StoreStatus {
  /** null = unknown — do not render an Open/Closed pill. */
  isOpen: boolean | null;
  opensAt: string | null;
  closesAt: string | null;
  hoursLabel: string | null;
  etaMinutes: number | null;
  deliveryFeePaisa: number | null;
  freeAbovePaisa: number | null;
}

export function storeStatus(store: Store | null | undefined): StoreStatus {
  const s = store as Record<string, unknown> | null | undefined;
  const opensAt = typeof s?.openLocal === 'string' && s.openLocal ? s.openLocal : null;
  const closesAt = typeof s?.closeLocal === 'string' && s.closeLocal ? s.closeLocal : null;
  return {
    isOpen: typeof s?.openNow === 'boolean' ? s.openNow : null,
    opensAt,
    closesAt,
    hoursLabel: opensAt && closesAt ? `${opensAt} – ${closesAt}` : null,
    etaMinutes: typeof s?.etaMinutes === 'number' && Number.isFinite(s.etaMinutes) ? s.etaMinutes : null,
    deliveryFeePaisa:
      typeof s?.deliveryFeePaisa === 'number' && Number.isFinite(s.deliveryFeePaisa) ? s.deliveryFeePaisa : null,
    freeAbovePaisa:
      typeof s?.freeDeliveryAbovePaisa === 'number' && Number.isFinite(s.freeDeliveryAbovePaisa)
        ? s.freeDeliveryAbovePaisa
        : null,
  };
}

/** ADD gate: only positively-known closed blocks ordering. */
export function storeClosed(store: Store | null | undefined): boolean {
  return store?.openNow === false;
}

/** Offer chip copy: `SAVE50 · ₹50 off when cart ≥ ₹100`. */
export function offerChipLabel(promo: Pick<PromoCode, 'code' | 'description'>): string {
  return promo.description ? `${promo.code} · ${promo.description}` : promo.code;
}
