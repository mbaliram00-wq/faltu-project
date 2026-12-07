/**
 * Display-only labels for the restaurant partner surface.
 * Ported from apps/restaurant-mobile/src/labels.ts so web and mobile agree.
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

/** Display only: distinguish assignment from completed physical handover. */
export function orderWaitCopy(status: string): string {
  switch (status) {
    case 'PACKED':
      return 'Waiting for a rider';
    case 'ASSIGNED':
      return 'Rider assigned — awaiting pickup';
    case 'PICKED_UP':
      return 'Picked up by rider';
    case 'IN_TRANSIT':
      return 'Out for delivery';
    default:
      return bucketOf(status) === 'UNKNOWN' ? 'Refresh order status' : 'No action available';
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

/** One kitchen-ticket line (P1): qty × name with a veg marker and mods. */
export interface TicketLine {
  qty: number;
  /** null when the read model has no name — renderers fall back to the id. */
  name: string | null;
  productId: string;
  veg: boolean | null;
  /** Display-ready `Name: value` strings, mobile parity. */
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

/** One money-audited line of the collapsible bill (Zomato parity). Paisa only. */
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

export function customerOrderCounts(orders: readonly { buyerId?: string | null }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    const b = o.buyerId;
    if (typeof b === 'string' && b) m.set(b, (m.get(b) ?? 0) + 1);
  }
  return m;
}

/** Zomato customer ordinal: 'New customer' for the first sight, "Order #n" after. */
export function customerOrdinal(count: number): string {
  return count <= 1 ? 'New customer' : `Order #${count}`;
}

/** Multi-outlet rollup (Swiggy/Zomato shot-1): online count over owned outlets. */
export function outletOnlineSummary(stores: { isOpen?: boolean }[]): { total: number; online: number } {
  const total = stores.length;
  const online = stores.filter((s) => s.isOpen === true).length;
  return { total, online };
}

/** Owner's Hub (Swiggy/Zomato shot-3): returning-buyer share of unique buyers. */
export function funnelPct(unique: number, returning: number): number {
  if (!Number.isFinite(unique) || unique <= 0) return 0;
  const r = Math.round((returning / unique) * 100);
  return Math.max(0, Math.min(100, r));
}

/** Scale factor so the largest bar maps to 1 (avoids div-by-zero). */
export function barScaleMax(values: readonly number[]): number {
  if (!values.length) return 1;
  return Math.max(...values, 1);
}

/** Display ledger facts separately from settlement calculation and bank credit. */
export function payoutRecordLabel(status: string | null | undefined): string {
  switch (status) {
    case 'PENDING': return 'Payout record pending';
    case 'PROCESSING': return 'Payout record processing';
    case 'SUCCESS': return 'Success recorded — check bank credit';
    case 'FAILED': return 'Payout record failed';
    case 'REVERSED': return 'Payout record reversed';
    case null:
    case undefined: return 'No payout record available';
    default: return 'Unknown payout record status';
  }
}

export function settlementRecordLabel(status: string): string {
  switch (status) {
    case 'CALCULATING': return 'Calculating statement';
    case 'READY': return 'Statement ready';
    case 'PAYOUT_CREATED': return 'Payout record created';
    case 'FAILED': return 'Statement calculation failed';
    default: return 'Unknown statement status';
  }
}
