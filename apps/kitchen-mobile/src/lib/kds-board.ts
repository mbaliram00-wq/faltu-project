/**
 * Pure KDS board logic — lanes, elapsed timing, delay bands, operational sort.
 *
 * Canonical twin: `apps/kitchen-web/src/lib/kds-board.ts` (same rules, same
 * tests). Kept app-local because the two surfaces cannot import each other;
 * promote to a shared package if a third consumer appears.
 *
 * Timing is anchored on server timestamps (`Order.createdAt` /
 * `prepStartedAt` / `updatedAt`); this module never invents authoritative
 * state. Delay bands are a *display* heuristic — there is no backend
 * target-ready field yet — and must not be read as SLA truth.
 */

export type KdsBucket = 'NEW' | 'PREPARING' | 'READY' | 'OTHER';
export type DelayBand = 'NORMAL' | 'AT_RISK' | 'DELAYED' | 'CRITICAL';

export interface DelayThresholds {
  /** Minutes at which a line becomes AT_RISK. */
  atRisk: number;
  /** Minutes at which a line becomes DELAYED. */
  delayed: number;
  /** Minutes at which a line becomes CRITICAL. */
  critical: number;
}

/** Display-only defaults pending a backend target-ready field. */
export const DEFAULT_DELAY_THRESHOLDS: DelayThresholds = { atRisk: 8, delayed: 15, critical: 25 };

/** Map an order status to its kitchen lane. */
export function bucketOf(status: string): KdsBucket {
  switch (String(status)) {
    case 'PAYMENT_CONFIRMED':
      return 'NEW';
    case 'STORE_ACCEPTED':
    case 'PICKING':
      return 'PREPARING';
    case 'PACKED':
      return 'READY';
    default:
      return 'OTHER';
  }
}

/** Lane display order — action-needed first. */
export const BUCKET_ORDER: KdsBucket[] = ['NEW', 'PREPARING', 'READY', 'OTHER'];

/** Seconds elapsed since a server ISO timestamp; null when absent/invalid. */
export function elapsedSeconds(startIso: string | null | undefined, now: number): number | null {
  if (!startIso) return null;
  const t = new Date(startIso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / 1000));
}

/** `m:ss` (or `h:mm:ss` past an hour). */
export function formatElapsed(seconds: number | null): string {
  if (seconds == null) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Display-only delay band for an elapsed duration. */
export function classifyDelay(
  elapsedMinutes: number,
  thresholds: DelayThresholds = DEFAULT_DELAY_THRESHOLDS,
): DelayBand {
  if (elapsedMinutes >= thresholds.critical) return 'CRITICAL';
  if (elapsedMinutes >= thresholds.delayed) return 'DELAYED';
  if (elapsedMinutes >= thresholds.atRisk) return 'AT_RISK';
  return 'NORMAL';
}

/** Human label for a band — shown alongside the time so urgency never relies on colour. */
export function delayLabel(band: DelayBand): string {
  switch (band) {
    case 'AT_RISK':
      return 'AT RISK';
    case 'DELAYED':
      return 'DELAYED';
    case 'CRITICAL':
      return 'CRITICAL';
    default:
      return '';
  }
}

/** Whole minutes until the next worse band; null once CRITICAL. Powers "at risk in 3 min". */
export function minutesToNextBand(
  elapsedMinutes: number,
  thresholds: DelayThresholds = DEFAULT_DELAY_THRESHOLDS,
): number | null {
  const band = classifyDelay(elapsedMinutes, thresholds);
  if (band === 'CRITICAL') return null;
  const next = band === 'NORMAL' ? thresholds.atRisk : band === 'AT_RISK' ? thresholds.delayed : thresholds.critical;
  return Math.max(0, Math.ceil(next - elapsedMinutes));
}

/** Which server timestamp a lane's clock runs from. */
export function ageAnchor(
  status: string,
  order: { createdAt?: string; prepStartedAt?: string | null; updatedAt?: string },
): string | null {
  const bucket = bucketOf(status);
  if (bucket === 'PREPARING') return order.prepStartedAt ?? order.createdAt ?? null;
  if (bucket === 'READY') return order.updatedAt ?? order.prepStartedAt ?? order.createdAt ?? null;
  return order.createdAt ?? null;
}

/** The single forward transition the kitchen owns, per status. */
export type KitchenAction = 'accept' | 'startPrep' | 'markReady';

export interface KitchenTransition {
  action: KitchenAction;
  /** Target order status — must exist in the order state machine. */
  to: string;
}

/**
 * Exactly one primary action per order (§14). Statuses the kitchen does not
 * own (READY / OTHER) return null — the screen renders no competing CTA.
 */
export function nextTransition(status: string): KitchenTransition | null {
  switch (String(status)) {
    case 'PAYMENT_CONFIRMED':
      return { action: 'accept', to: 'STORE_ACCEPTED' };
    case 'STORE_ACCEPTED':
      return { action: 'startPrep', to: 'PICKING' };
    case 'PICKING':
      return { action: 'markReady', to: 'PACKED' };
    default:
      return null;
  }
}

const BUCKET_RANK: Record<KdsBucket, number> = { NEW: 0, PREPARING: 1, READY: 2, OTHER: 3 };

/**
 * Operational order: action-needed lane first, then oldest first within a lane.
 * Deterministic display ordering only — not a competing priority engine.
 */
export function sortForKitchen<T extends { status: string; createdAt?: string }>(orders: T[]): T[] {
  return orders
    .map((o, i) => ({ o, i }))
    .sort((a, b) => {
      const rank = BUCKET_RANK[bucketOf(a.o.status)] - BUCKET_RANK[bucketOf(b.o.status)];
      if (rank !== 0) return rank;
      const ca = String(a.o.createdAt ?? '');
      const cb = String(b.o.createdAt ?? '');
      if (ca !== cb) return ca < cb ? -1 : 1;
      return a.i - b.i; // stable
    })
    .map(({ o }) => o);
}

export interface Lane<T> {
  bucket: KdsBucket;
  orders: T[];
}

/**
 * Group sorted orders into non-empty lanes. `includeOther` keeps terminal /
 * unknown statuses visible (used by the "show all" toggle).
 */
export function groupLanes<T extends { status: string; createdAt?: string }>(
  orders: T[],
  opts: { includeOther?: boolean } = {},
): Lane<T>[] {
  const sorted = sortForKitchen(orders);
  const lanes: Lane<T>[] = [];
  for (const bucket of BUCKET_ORDER) {
    if (bucket === 'OTHER' && !opts.includeOther) continue;
    const inLane = sorted.filter((o) => bucketOf(o.status) === bucket);
    if (inLane.length) lanes.push({ bucket, orders: inLane });
  }
  return lanes;
}
