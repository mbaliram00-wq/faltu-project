export interface RestaurantStatus {
  isOpen: boolean;
  opensAt: string | null;
  closesAt: string | null;
  etaMinutes: number | null;
  etaLabel: string | null;
  deliveryFeePaisa: number | null;
  freeAbovePaisa: number | null;
  feeLabel: string | null;
  freeAboveLabel: string | null;
  minOrderPaisa: number | null;
  serviceableLabel: string | null;
}

/**
 * Derive honest restaurant-status from client-held data
 * (delivery city SLA + city config). No API changes.
 */
export function restaurantStatus({
  deliveryInfo,
  cityConfig,
  serviceable,
}: {
  deliveryInfo?:
    | { openNow: boolean; etaMinutes: number | null; openLocal: string; closeLocal: string }
    | null;
  cityConfig?:
    | { deliveryFeePaisa?: number; freeDeliveryAbovePaisa?: number }
    | null;
  serviceable?: boolean | null;
}): RestaurantStatus {
  // ── Open / closed ──
  const openNow = deliveryInfo?.openNow ?? serviceable ?? false;
  const opensAt = deliveryInfo?.openLocal ?? null;
  const closesAt = deliveryInfo?.closeLocal ?? null;

  const isOpen = openNow !== false;

  // ── ETA ──
  const etaMinutes = deliveryInfo?.etaMinutes ?? null;
  const etaLabel = etaMinutes != null ? `${etaMinutes} min` : null;

  // ── Delivery fee & free-delivery ──
  const deliveryFeePaisa = cityConfig?.deliveryFeePaisa ?? null;
  const freeAbovePaisa = cityConfig?.freeDeliveryAbovePaisa ?? null;

  const feeLabel = deliveryFeePaisa != null
    ? `${formatPaisa(deliveryFeePaisa)} delivery`
    : null;

  const freeAboveLabel = freeAbovePaisa != null
    ? `Free delivery above ${formatPaisa(freeAbovePaisa)}`
    : null;

  // ── Serviceable label ──
  const serviceableLabel = serviceable != null
    ? serviceable
      ? 'Open now'
      : 'Store closed'
    : null;

  return {
    isOpen,
    opensAt,
    closesAt,
    etaMinutes,
    etaLabel,
    deliveryFeePaisa,
    freeAbovePaisa,
    feeLabel,
    freeAboveLabel,
    minOrderPaisa: 0, // backend has no per-store minimum; documented in ceilings
    serviceableLabel,
  };
}

/** Format paisa as `₹N` (one decimal). */
function formatPaisa(ps: number): string {
  const rupees = (ps / 100).toFixed(1);
  return `₹${rupees}`;
}