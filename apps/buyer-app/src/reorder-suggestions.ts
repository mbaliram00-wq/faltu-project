/**
 * Multi-basket reorder — surfaces 3-4 quick reorder options based on
 * order history: most recent, same weekday last week, frequent-items.
 *
 * The consumer renders a horizontal scroll of cards (not all at once).
 * ponytail: pure aggregation, no UI, no date library. ISO date strings only.
 */

export interface OrderRecord {
  id: string;
  /** ISO date when the order was placed. */
  placedAt: string;
  storeId: string;
  storeName?: string;
  items: { productId: string; quantity: number }[];
  totalPaisa: number;
}

export type ReorderKind = 'last' | 'same-weekday' | 'frequent' | 'favorite';

export interface ReorderSuggestion {
  kind: ReorderKind;
  title: string;
  /** One-line subtitle, e.g. "From last Friday" or "5 items, 3 stores". */
  subtitle: string;
  storeId: string;
  storeName: string;
  totalPaisa: number;
  items: { productId: string; quantity: number }[];
  /** Lower is more confident (helps the consumer rank). */
  score: number;
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function daysAgo(iso: string, now: string): number {
  return Math.floor((new Date(now).getTime() - new Date(iso).getTime()) / DAY_MS);
}

function sameWeekday(iso: string, targetDow: number): boolean {
  return new Date(iso).getUTCDay() === targetDow;
}

export interface ReorderListOpts {
  /** Maximum suggestions returned (default 4). */
  max?: number;
  /** Filter to a specific store if the user is browsing that store. */
  preferredStoreId?: string;
}

export function reorderSuggestions(
  orders: OrderRecord[],
  now: string,
  opts: ReorderListOpts = {},
): ReorderSuggestion[] {
  const max = opts.max ?? 4;
  const targetDow = new Date(now).getUTCDay();
  const out: ReorderSuggestion[] = [];

  const sorted = [...orders].sort(
    (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
  );

  // 1. Most recent order
  if (sorted[0]) {
    const o = sorted[0];
    out.push({
      kind: 'last',
      title: 'Order again',
      subtitle: `From ${o.storeName ?? 'last store'} · ${daysAgo(o.placedAt, now)}d ago`,
      storeId: o.storeId,
      storeName: o.storeName ?? 'Last store',
      totalPaisa: o.totalPaisa,
      items: o.items,
      score: 0,
    });
  }

  // 2. Same weekday last week
  const sameDay = sorted.find(
    (o) => o.id !== sorted[0]?.id && sameWeekday(o.placedAt, targetDow) && daysAgo(o.placedAt, now) <= 14,
  );
  if (sameDay) {
    out.push({
      kind: 'same-weekday',
      title: 'Your usual',
      subtitle: `Last ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][targetDow]}`,
      storeId: sameDay.storeId,
      storeName: sameDay.storeName ?? 'Last store',
      totalPaisa: sameDay.totalPaisa,
      items: sameDay.items,
      score: 1,
    });
  }

  // 3. Frequent items — aggregate productIds ordered 3+ times
  const counts = new Map<string, { qty: number; lastStoreId: string; lastStoreName?: string; total: number }>();
  for (const o of sorted) {
    for (const it of o.items) {
      const cur = counts.get(it.productId) ?? { qty: 0, lastStoreId: o.storeId, lastStoreName: o.storeName, total: 0 };
      cur.qty += it.quantity;
      cur.lastStoreId = o.storeId;
      cur.lastStoreName = o.storeName;
      cur.total += 1;
      counts.set(it.productId, cur);
    }
  }
  const frequent = Array.from(counts.entries())
    .filter(([, v]) => v.total >= 3)
    .sort((a, b) => b[1].qty - a[1].qty)
    .slice(0, 6)
    .map(([productId, v]) => ({ productId, quantity: Math.min(v.qty, 6) }));
  if (frequent.length >= 1) {
    const sampleStore = sorted[0]?.storeId ?? frequent[0]?.productId ?? '';
    out.push({
      kind: 'frequent',
      title: 'Frequently bought',
      subtitle: `${frequent.length} essentials`,
      storeId: sampleStore,
      storeName: sorted[0]?.storeName ?? 'Last store',
      totalPaisa: 0,
      items: frequent,
      score: 2,
    });
  }

  if (opts.preferredStoreId) {
    out.sort((a, b) => {
      const aMatch = a.storeId === opts.preferredStoreId ? 0 : 1;
      const bMatch = b.storeId === opts.preferredStoreId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.score - b.score;
    });
  } else {
    out.sort((a, b) => a.score - b.score);
  }

  return out.slice(0, max);
}
