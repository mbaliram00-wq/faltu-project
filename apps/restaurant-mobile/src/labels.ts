/**
 * Display-only labels for the restaurant partner surface.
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
  /** Confirm before firing — only cancel is destructive. */
  confirm?: boolean;
}

/** One primary CTA per card. null = no action (handoff / terminal). */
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

export type StockLevel = 'OUT' | 'LOW' | 'IN';

/** Local display guess: 0 = Out, 1–5 = Low, else In stock. Not a server field. */
export function stockLevel(qty: number | null | undefined): StockLevel {
  const q = qty ?? 0;
  if (q <= 0) return 'OUT';
  if (q <= 5) return 'LOW';
  return 'IN';
}

export function stockLabel(level: StockLevel): string {
  return level === 'OUT' ? 'Out' : level === 'LOW' ? 'Low' : 'In stock';
}

/** Store intake mode → screen label. No HOURS MISCONFIGURED. */
export function storeStatusLabel(intakeMode: string | undefined | null, isOpen: boolean | undefined | null): string {
  const m = String(intakeMode || '').toUpperCase();
  if (m === 'PAUSED') return 'Paused';
  if (m === 'CLOSED') return 'Closed';
  if (m === 'BUSY') return 'Busy';
  if (m === 'SCHEDULED') return 'Scheduled';
  if (m === 'OPEN') return 'Open';
  return isOpen === false ? 'Closed' : 'Open';
}

/** Suggest pause/resume action for intake. */
export function intakeAction(intakeMode: string | undefined | null): { to: 'PAUSED' | 'OPEN'; label: string } | null {
  const m = String(intakeMode || '').toUpperCase();
  if (m === 'PAUSED' || m === 'CLOSED') return { to: 'OPEN', label: 'Resume' };
  if (m === 'OPEN' || m === 'BUSY' || m === '' || m === 'UNDEFINED') return { to: 'PAUSED', label: 'Pause' };
  return { to: 'PAUSED', label: 'Pause' };
}

/**
 * Delayed tag for New orders. Missing SLA (etaMinutes ≤ 0) → no chip,
 * callers show age only. Age of a day+ → Nd late.
 */
export function delayTag(
  createdAtIso: string | null | undefined,
  slaMinutes: number | null | undefined,
  now: number,
): { kind: 'over' | 'aging' | 'none'; label: string } {
  const sla = typeof slaMinutes === 'number' && slaMinutes > 0 ? slaMinutes : 0;
  if (!createdAtIso) return { kind: 'none', label: '' };
  const created = Date.parse(createdAtIso);
  if (!Number.isFinite(created)) return { kind: 'none', label: '' };
  const ageMin = Math.floor((now - created) / 60_000);
  if (ageMin <= 0) return { kind: 'none', label: '' };
  if (sla <= 0) return { kind: 'none', label: '' };
  const over = ageMin >= sla;
  const aging = !over && ageMin >= Math.round(sla / 2);
  if (!over && !aging) return { kind: 'none', label: '' };
  const DAY = 24 * 60;
  if (ageMin >= DAY) return { kind: 'over', label: `${Math.floor(ageMin / DAY)}d late` };
  return over ? { kind: 'over', label: `SLA +${ageMin - sla}m` } : { kind: 'aging', label: `Aging ${ageMin}m` };
}

/** Priority: oldest New first, else oldest Accepted. null = no live work. */
export function pickPriority<
  T extends { status: string; createdAt?: string | null },
>(orders: T[]): T | null {
  let best: T | null = null;
  let bestKey = Number.POSITIVE_INFINITY;
  for (const o of orders) {
    const b = bucketOf(o.status);
    if (b !== 'NEW' && b !== 'ACCEPTED') continue;
    const rank = b === 'NEW' ? 0 : 1;
    const ts = o.createdAt ? Date.parse(o.createdAt) : Number.POSITIVE_INFINITY;
    const key = rank * 1e15 + (Number.isFinite(ts) ? ts : 1e14);
    if (key < bestKey) {
      bestKey = key;
      best = o;
    }
  }
  return best;
}

/** Integer-paisa guard for price input. Rejects float / ≤ 0. */
export function parsePaisaInput(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) return null;
  return n;
}
