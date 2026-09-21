/**
 * Partner order logic — queue buckets, timing, and the actions a merchant owns.
 *
 * Pure and tested, so the merchant's *rules* live in one place rather than in
 * render code.
 *
 * ROLE BOUNDARY: the partner owns acceptance (`PAYMENT_CONFIRMED →
 * STORE_ACCEPTED`) and completing a post-delivery return (`RETURN_REQUESTED →
 * RETURNED`). Picking, packing and rider assignment belong to the Picker,
 * Kitchen and Dispatch surfaces even though the backend role matrix also
 * permits them here — this console does not offer them.
 *
 * TIMING: elapsed time is anchored on server timestamps only. There is no
 * backend target-ready field, so the delay threshold is an explicit *display*
 * heuristic, not an SLA.
 */

import type { Order } from '@faltu/api-client';

export type PartnerBucket = 'NEW' | 'ACTIVE' | 'COMPLETED';

/** Statuses the merchant still has to accept. */
const NEW_STATUSES = new Set(['PAYMENT_CONFIRMED']);
/** Closed statuses — nothing further for the merchant to do. */
const COMPLETED_STATUSES = new Set([
  'DELIVERED',
  'SETTLED',
  'CANCELLED',
  'REFUNDED',
  'RETURNED',
  'REJECTED',
]);

/** Minutes of total order age before an active order is shown as delayed. */
export const DEFAULT_DELAY_MINUTES = 25;

export function partnerBucketOf(status: string): PartnerBucket {
  const s = String(status);
  if (NEW_STATUSES.has(s)) return 'NEW';
  if (COMPLETED_STATUSES.has(s)) return 'COMPLETED';
  return 'ACTIVE';
}

export function isDelayed(order: Pick<Order, 'status' | 'createdAt'>, now: number, thresholdMinutes = DEFAULT_DELAY_MINUTES): boolean {
  if (partnerBucketOf(String(order.status)) !== 'ACTIVE') return false;
  const seconds = elapsedSeconds(order.createdAt, now);
  if (seconds == null) return false;
  return Math.floor(seconds / 60) >= thresholdMinutes;
}

/** Seconds since a server ISO timestamp; null when absent/invalid. */
export function elapsedSeconds(startIso: string | null | undefined, now: number): number | null {
  if (!startIso) return null;
  const t = new Date(startIso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / 1000));
}

/** The single forward action the merchant owns for this status, if any. */
export type PartnerAction = 'accept' | 'completeReturn';

export interface PartnerTransition {
  action: PartnerAction;
  /** Target status — must be a real edge in the order state machine. */
  to: string;
  /** Destructive actions earn confirmation friction. */
  destructive: boolean;
}

export function partnerTransition(status: string): PartnerTransition | null {
  switch (String(status)) {
    case 'PAYMENT_CONFIRMED':
      return { action: 'accept', to: 'STORE_ACCEPTED', destructive: false };
    case 'RETURN_REQUESTED':
      return { action: 'completeReturn', to: 'RETURNED', destructive: true };
    default:
      return null;
  }
}

const BUCKET_ORDER: PartnerBucket[] = ['NEW', 'ACTIVE', 'COMPLETED'];

export interface QueueLane<T> {
  bucket: PartnerBucket;
  orders: T[];
}

/** Newest-first within a lane; lanes ordered by urgency. */
export function groupQueue<T extends { status: string; createdAt?: string }>(orders: T[]): QueueLane<T>[] {
  const lanes: QueueLane<T>[] = [];
  for (const bucket of BUCKET_ORDER) {
    const inLane = orders
      .filter((o) => partnerBucketOf(String(o.status)) === bucket)
      .sort((a, b) => {
        const ca = String(a.createdAt ?? '');
        const cb = String(b.createdAt ?? '');
        return ca < cb ? 1 : ca > cb ? -1 : 0;
      });
    if (inLane.length) lanes.push({ bucket, orders: inLane });
  }
  return lanes;
}

// ── Action required (§5) ────────────────────────────────────────────────────
// Every item below is derived from real data. Nothing is manufactured: when
// there is nothing to do the list is empty and the UI shows a calm state.

export type RequirementSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export interface Requirement {
  id: string;
  severity: RequirementSeverity;
  title: string;
  detail: string;
  /** Which screen resolves it. */
  target: 'orders' | 'menu';
  /** Optional order the admin can jump straight to. */
  orderId?: string;
}

export interface RequirementInput {
  orders: Order[];
  /** Products with 0 available stock. */
  outOfStock: number;
  /** Products with low but non-zero stock. */
  lowStock: number;
  now: number;
  delayThresholdMinutes?: number;
}

export function deriveRequirements(input: RequirementInput): Requirement[] {
  const out: Requirement[] = [];
  const threshold = input.delayThresholdMinutes ?? DEFAULT_DELAY_MINUTES;

  const toAccept = input.orders.filter((o) => String(o.status) === 'PAYMENT_CONFIRMED');
  if (toAccept.length > 0) {
    out.push({
      id: 'accept',
      severity: 'HIGH',
      title: `${toAccept.length} order${toAccept.length === 1 ? '' : 's'} waiting for acceptance`,
      detail: 'Customers are waiting. Accept to start preparation.',
      target: 'orders',
      orderId: String(toAccept[0]?.id ?? ''),
    });
  }

  const returns = input.orders.filter((o) => String(o.status) === 'RETURN_REQUESTED');
  if (returns.length > 0) {
    out.push({
      id: 'returns',
      severity: 'HIGH',
      title: `${returns.length} return${returns.length === 1 ? '' : 's'} to complete`,
      detail: 'A post-delivery return is waiting on your decision.',
      target: 'orders',
      orderId: String(returns[0]?.id ?? ''),
    });
  }

  const delayed = input.orders.filter((o) => isDelayed(o, input.now, threshold));
  if (delayed.length > 0) {
    out.push({
      id: 'delayed',
      severity: 'MEDIUM',
      title: `${delayed.length} order${delayed.length === 1 ? '' : 's'} running late`,
      detail: `Open for more than ${threshold} minutes.`,
      target: 'orders',
      orderId: String(delayed[0]?.id ?? ''),
    });
  }

  if (input.outOfStock > 0) {
    out.push({
      id: 'oos',
      severity: 'MEDIUM',
      title: `${input.outOfStock} item${input.outOfStock === 1 ? '' : 's'} out of stock`,
      detail: 'Customers cannot order these until you restock.',
      target: 'menu',
    });
  }

  if (input.lowStock > 0) {
    out.push({
      id: 'low',
      severity: 'LOW',
      title: `${input.lowStock} item${input.lowStock === 1 ? '' : 's'} low on stock`,
      detail: 'Restock before the next rush.',
      target: 'menu',
    });
  }

  const rank: Record<RequirementSeverity, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export interface TodaySnapshot {
  orders: number;
  salesPaisa: number;
  avgOrderPaisa: number;
  awaitingAcceptance: number;
  active: number;
  delayed: number;
  completed: number;
}

/**
 * Operational snapshot from the loaded order set. This is a *client-side
 * derivation over today's loaded orders*, not a reporting API — the UI labels
 * it as such.
 */
export function todaySnapshot(orders: Order[], now: number, delayThresholdMinutes = DEFAULT_DELAY_MINUTES): TodaySnapshot {
  const salesPaisa = orders.reduce((sum, o) => sum + (typeof o.totalPaisa === 'number' ? o.totalPaisa : 0), 0);
  return {
    orders: orders.length,
    salesPaisa,
    avgOrderPaisa: orders.length > 0 ? Math.round(salesPaisa / orders.length) : 0,
    awaitingAcceptance: orders.filter((o) => String(o.status) === 'PAYMENT_CONFIRMED').length,
    active: orders.filter((o) => partnerBucketOf(String(o.status)) === 'ACTIVE').length,
    delayed: orders.filter((o) => isDelayed(o, now, delayThresholdMinutes)).length,
    completed: orders.filter((o) => partnerBucketOf(String(o.status)) === 'COMPLETED').length,
  };
}
