/**
 * Display-only labels for the restaurant partner surface.
 * Never persisted — the server owns the real state machine (ADR-002/010).
 * Partner CTA set: Accept → Start preparing → Mark ready (→ PACKED).
 * Partner cannot set DELIVERED — rider does that.
 */

import { paisa } from '@faltu/utils/ui';

export type OrderBucket = 'NEW' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'HANDED_OFF' | 'COMPLETED' | 'CANCELLED' | 'UNKNOWN';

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
    case 'ASSIGNED':
      // Assignment is not proof of physical pickup.
      return 'READY';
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
      // Unknown server states must never be presented as a successful handoff.
      return 'UNKNOWN';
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

/**
 * Live CTA timer, Zomato-style: preparing orders count down to the declared
 * prep target (`prepStartedAt + prepMinutes`), earlier ones to the store SLA
 * from `createdAt`. Display-only — never enforced. Empty when no source.
 */
export function ctaTimer(
  o: { createdAt?: string | null; prepStartedAt?: string | null; prepMinutes?: number | null },
  slaMinutes: number | null | undefined,
  now: number,
): string {
  const prepStart = o.prepStartedAt ? Date.parse(o.prepStartedAt) : NaN;
  const prepMin = typeof o.prepMinutes === 'number' && o.prepMinutes > 0 ? o.prepMinutes : 0;
  if (Number.isFinite(prepStart) && prepMin > 0) {
    return fmtRemaining(prepStart + prepMin * 60_000 - now);
  }
  const sla = typeof slaMinutes === 'number' && slaMinutes > 0 ? slaMinutes : 0;
  const created = o.createdAt ? Date.parse(o.createdAt) : NaN;
  if (sla > 0 && Number.isFinite(created)) {
    return fmtRemaining(created + sla * 60_000 - now);
  }
  return '';
}

/** `m:ss` left, `+m:ss` when past the target. */
/** `m:ss` left, `+m:ss` when past the target, `Nd late` past a day. */
function fmtRemaining(msLeft: number): string {
  const total = Math.floor(Math.abs(msLeft) / 1000);
  if (msLeft <= 0 && total >= 86_400) return `${Math.floor(total / 86_400)}d late`;
  const text = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  return msLeft <= 0 ? `+${text}` : text;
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

/** Large-order chip (P4): 5+ plates need a heads-up before accepting. */
export function isLargeOrder(o: { items?: readonly { quantity?: number | null }[] | null }): boolean {
  const plates = (o.items ?? []).reduce(
    (n, it) => n + (typeof it.quantity === 'number' && it.quantity > 0 ? Math.floor(it.quantity) : 1),
    0,
  );
  return plates >= 5;
}

/**
 * Rider line for the card (P4), derived from the order lifecycle — the only
 * rider truth the board actually has. null = the rider stage has not begun;
 * never fabricate an assignment the data does not show.
 */
export function riderStatusLabel(status: string): string | null {
  switch (String(status)) {
    case 'PACKED':
      return 'Waiting for rider';
    case 'ASSIGNED':
      return 'Rider assigned';
    case 'PICKED_UP':
      return 'Rider picked up';
    case 'IN_TRANSIT':
      return 'On the way';
    default:
      return null;
  }
}

/** buyerId → order count across the loaded board. No extra queries. */
export function customerOrderCounts(orders: readonly Record<string, unknown>[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    const b = o['buyerId'];
    if (typeof b === 'string' && b) m.set(b, (m.get(b) ?? 0) + 1);
  }
  return m;
}

/** True when loaded history shows at least one other order from this customer. */
export function isReturningCustomer(counts: Map<string, number>, buyerId?: string | null): boolean {
  return !!buyerId && (counts.get(buyerId) ?? 0) >= 2;
}

/** One kitchen-ticket line (P3 print): qty × name with a veg marker and mods. */
export interface TicketLine {
  qty: number;
  /** null when the read model has no name — renderers fall back to the id. */
  name: string | null;
  productId: string;
  veg: boolean | null;
  /** Display-ready `Name: value` strings. */
  mods: string[];
}

interface TicketItemInput {
  productId: string | number;
  name?: string | null;
  quantity?: number | null;
  veg?: boolean | null;
  customizations?: readonly { name?: string | null; value?: string | null; pricePaisa?: number | null }[] | null;
}

/** Flatten an order into display-only ticket lines. Never mutates the order. */
export function ticketLines(order: { items?: readonly TicketItemInput[] | null }): TicketLine[] {
  return (order.items ?? []).map((it) => ({
    qty:
      typeof it.quantity === 'number' && Number.isFinite(it.quantity) && it.quantity > 0
        ? Math.floor(it.quantity)
        : 1,
    name: it.name ?? null,
    productId: String(it.productId),
    veg: it.veg === true || it.veg === false ? it.veg : null,
    mods: (it.customizations ?? [])
      // Priced add-ons (value empty) render with a +₹ suffix (Zomato "Extra cheese +₹2.50").
      .map((c) => {
        const base = c.name && c.value ? `${c.name}: ${c.value}` : c.name || c.value || '';
        return `${base}${!c.value && c.pricePaisa ? ` +${paisa(c.pricePaisa)}` : ''}`;
      })
      .filter(Boolean),
  }));
}

/** Merchant refuse codes — mirrors the merchant-reject API contract. */
export type MerchantRejectCode = 'IOOS' | 'KITCHEN_CLOSED' | 'TOO_BUSY' | 'OTHER';

export const REJECT_REASONS: { code: MerchantRejectCode; label: string; needsItems: boolean }[] = [
  { code: 'IOOS', label: 'Item unavailable', needsItems: true },
  { code: 'KITCHEN_CLOSED', label: 'Kitchen closed', needsItems: false },
  { code: 'TOO_BUSY', label: 'Too busy', needsItems: false },
  { code: 'OTHER', label: 'Other', needsItems: false },
];

/** The kitchen may still refuse only before it starts moving (server-enforced). */
export function canReject(status: string): boolean {
  const s = String(status);
  return s === 'PAYMENT_CONFIRMED' || s === 'STORE_ACCEPTED';
}

/** Restock plan (P5): ids of 86'd dishes, in menu order. */
export function restockIds(
  products: readonly { id: string | number; listed?: boolean | null }[],
): string[] {
  return products.filter((p) => p.listed === false).map((p) => String(p.id));
}

/** One money-audited line of the collapsible bill (Zomato parity). Paisa only.
 *  Ported from apps/restaurant-web/src/labels.ts so web and mobile agree. */
export interface BillRow {
  label: string;
  /** Integer paisa; negative = money off (discount). */
  paisa: number;
}

/** Ordered bill breakdown for one order; zero rows omitted, grand total last. */
export function billRows(order: {
  totalPaisa?: number | null;
  deliveryFeePaisa?: number | null;
  surgeFeePaisa?: number | null;
  tipPaisa?: number | null;
  discountPaisa?: number | null;
  items?: readonly {
    quantity?: number | null;
    unitPricePaisa?: number | null;
  }[] | null;
}): BillRow[] {
  let itemsPaisa = 0;
  for (const it of order.items ?? []) {
    const qty =
      typeof it.quantity === 'number' && Number.isFinite(it.quantity) && it.quantity > 0
        ? Math.floor(it.quantity)
        : 1;
    // unitPrice already includes priced add-ons (folded at order pricing).
    itemsPaisa += Math.round(it.unitPricePaisa ?? 0) * qty;
  }
  const optional: BillRow[] = [
    { label: 'Delivery fee', paisa: Math.round(order.deliveryFeePaisa ?? 0) },
    { label: 'Surge', paisa: Math.round(order.surgeFeePaisa ?? 0) },
    { label: 'Tip', paisa: Math.round(order.tipPaisa ?? 0) },
    { label: 'Discount', paisa: -Math.round(order.discountPaisa ?? 0) },
  ];
  return [
    { label: 'Items', paisa: itemsPaisa },
    ...optional.filter((r) => r.paisa !== 0),
    { label: 'Order Total', paisa: Math.round(order.totalPaisa ?? 0) },
  ];
}

/** Normalize a partner phone to E.164 for /auth/otp (India default +91). */
export function toPhoneE164(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, '').trim();
  if (!/^\+?\d{10,15}$/.test(digits)) return null;
  if (digits.startsWith('+')) return digits;
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}
