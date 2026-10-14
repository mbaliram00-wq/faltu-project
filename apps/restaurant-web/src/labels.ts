/**
 * Display-only labels for the restaurant partner surface.
 * Ported from apps/restaurant-mobile/src/labels.ts so web and mobile agree.
 * Never persisted — the server owns the real state machine (ADR-002/010).
 * Partner CTA set: Accept → Start preparing → Mark ready (→ PACKED).
 * Partner cannot set DELIVERED — rider does that.
 */

export type OrderBucket = 'NEW' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'HANDED_OFF' | 'COMPLETED' | 'CANCELLED';

export function bucketOf(status: string): OrderBucket {
  switch (String(status)) {
    case 'PAYMENT_CONFIRMED':
      return 'NEW';
    case 'STORE_ACCEPTED':
      return 'ACCEPTED';
    case 'PICKING':
    case 'PACKING':
      return 'PREPARING';
    case 'PACKED':
      return 'READY';
    case 'ASSIGNED':
    case 'PICKED_UP':
    case 'IN_TRANSIT':
      return 'HANDED_OFF';
    case 'DELIVERED':
    case 'SETTLED':
    case 'COMPLETED':
      return 'COMPLETED';
    case 'CANCELLED':
    case 'REFUNDED':
    case 'FAILED_DELIVERY':
    case 'RETURNED':
    case 'REJECTED':
      return 'CANCELLED';
    default:
      return 'HANDED_OFF';
  }
}

export interface Cta {
  label: string;
  to: string;
}

/** One primary CTA per row. null = no action (handoff / terminal). */
export function primaryCta(status: string): Cta | null {
  switch (bucketOf(status)) {
    case 'NEW':
      return { label: 'Accept', to: 'STORE_ACCEPTED' };
    case 'ACCEPTED':
      return { label: 'Start preparing', to: 'PICKING' };
    case 'PREPARING':
      return { label: 'Mark ready', to: 'PACKED' };
    case 'READY':
      return null;
    default:
      return null;
  }
}

/** Secondary cancel — only while the machine can still reach CANCELLED. */
export function canCancel(status: string): boolean {
  const b = bucketOf(status);
  return b === 'NEW' || b === 'ACCEPTED' || b === 'PREPARING';
}

/** Store intake mode → screen label. */
export function storeStatusLabel(
  intakeMode: string | undefined | null,
  isOpen: boolean | undefined | null,
): string {
  const m = String(intakeMode || '').toUpperCase();
  if (m === 'PAUSED') return 'Paused';
  if (m === 'CLOSED') return 'Closed';
  if (m === 'BUSY') return 'Busy';
  if (m === 'SCHEDULED') return 'Scheduled';
  if (m === 'OPEN') return 'Open';
  return isOpen === false ? 'Closed' : 'Open';
}

/** Suggest pause/resume action for intake. */
export function intakeAction(
  intakeMode: string | undefined | null,
): { to: 'PAUSED' | 'OPEN'; label: string } | null {
  const m = String(intakeMode || '').toUpperCase();
  if (m === 'PAUSED' || m === 'CLOSED') return { to: 'OPEN', label: 'Resume' };
  return { to: 'PAUSED', label: 'Pause' };
}
