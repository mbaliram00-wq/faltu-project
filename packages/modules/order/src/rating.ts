/** Stage 17 lite: buyer order ratings — Redis `faltu:order:rating:{orderId}` + memory fallback. */
/** Stage 18 lite: store aggregates — Redis `faltu:store:rating:{storeId}`. */

export interface OrderRating {
  orderId: string;
  buyerId: string;
  stars: number;
  comment: string | null;
  createdAt: string;
  /** Stage 51: set when stars/comment patched. */
  updatedAt?: string | null;
  /** Zomato parity: merchant reply shown under the review. */
  reply?: string | null;
  repliedAt?: string | null;
}

/** Running aggregate for a store (Stage 18). */
export interface StoreRatingSummary {
  storeId: string;
  /** Mean stars, 1 decimal (e.g. 4.5). */
  average: number;
  count: number;
  sum: number;
}

export interface RatingKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  /** Stage 37: optional delete for rating keys. */
  del?(key: string): Promise<void>;
}

const KEY = (orderId: string) => `faltu:order:rating:${orderId}`;
const STORE_KEY = (storeId: string) => `faltu:store:rating:${storeId}`;
/** Keep ratings ~1 year. */
const TTL_SEC = 365 * 24 * 60 * 60;

const mem = new Map<string, OrderRating>();
const storeMem = new Map<string, { sum: number; count: number }>();

function parse(raw: string | null): OrderRating | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as OrderRating;
    if (!data || typeof data !== 'object') return null;
    if (!data.orderId || !data.buyerId) return null;
    if (typeof data.stars !== 'number') return null;
    return {
      orderId: String(data.orderId),
      buyerId: String(data.buyerId),
      stars: data.stars,
      comment: data.comment == null ? null : String(data.comment),
      createdAt: data.createdAt ?? new Date().toISOString(),
      updatedAt: data.updatedAt ? String(data.updatedAt) : null,
      reply: data.reply == null ? null : String(data.reply),
      repliedAt: data.repliedAt ? String(data.repliedAt) : null,
    };
  } catch {
    return null;
  }
}

export async function readRating(
  orderId: string,
  kv?: RatingKv,
): Promise<OrderRating | null> {
  if (kv) {
    try {
      const fromKv = parse(await kv.get(KEY(orderId)));
      if (fromKv) {
        mem.set(orderId, fromKv);
        return fromKv;
      }
    } catch {
      /* fall through */
    }
  }
  return mem.get(orderId) ?? null;
}

export async function saveRating(
  rating: OrderRating,
  kv?: RatingKv,
): Promise<OrderRating> {
  mem.set(rating.orderId, rating);
  if (kv) {
    try {
      await kv.set(KEY(rating.orderId), JSON.stringify(rating), TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
  return rating;
}

/** Stage 37: remove order rating from memory + KV. Returns prior rating if any. */
export async function deleteRating(
  orderId: string,
  kv?: RatingKv,
): Promise<OrderRating | null> {
  const existing = await readRating(orderId, kv);
  if (!existing) return null;
  mem.delete(orderId);
  if (kv) {
    try {
      if (kv.del) {
        await kv.del(KEY(orderId));
      } else {
        // Empty payload → parse fails → treated as missing
        await kv.set(KEY(orderId), '', TTL_SEC);
      }
    } catch {
      /* memory already cleared */
    }
  }
  return existing;
}

function toSummary(storeId: string, sum: number, count: number): StoreRatingSummary {
  const average = count <= 0 ? 0 : Math.round((sum / count) * 10) / 10;
  return { storeId, average, count, sum };
}

function parseStore(raw: string | null): { sum: number; count: number } | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { sum?: number; count?: number };
    if (!data || typeof data !== 'object') return null;
    const sum = Number(data.sum);
    const count = Number(data.count);
    if (!Number.isFinite(sum) || !Number.isFinite(count) || count < 0) return null;
    return { sum, count: Math.floor(count) };
  } catch {
    return null;
  }
}

export async function readStoreRating(
  storeId: string,
  kv?: RatingKv,
): Promise<StoreRatingSummary | null> {
  if (kv) {
    try {
      const fromKv = parseStore(await kv.get(STORE_KEY(storeId)));
      if (fromKv && fromKv.count > 0) {
        storeMem.set(storeId, fromKv);
        return toSummary(storeId, fromKv.sum, fromKv.count);
      }
    } catch {
      /* fall through */
    }
  }
  const m = storeMem.get(storeId);
  if (!m || m.count <= 0) return null;
  return toSummary(storeId, m.sum, m.count);
}

async function loadStoreAgg(
  storeId: string,
  kv?: RatingKv,
): Promise<{ sum: number; count: number }> {
  let sum = 0;
  let count = 0;
  if (kv) {
    try {
      const cur = parseStore(await kv.get(STORE_KEY(storeId)));
      if (cur) {
        sum = cur.sum;
        count = cur.count;
      }
    } catch {
      const m = storeMem.get(storeId);
      if (m) {
        sum = m.sum;
        count = m.count;
      }
    }
  } else {
    const m = storeMem.get(storeId);
    if (m) {
      sum = m.sum;
      count = m.count;
    }
  }
  return { sum, count };
}

async function persistStoreAgg(
  storeId: string,
  sum: number,
  count: number,
  kv?: RatingKv,
): Promise<StoreRatingSummary> {
  if (count <= 0) {
    storeMem.delete(storeId);
    if (kv) {
      try {
        if (kv.del) await kv.del(STORE_KEY(storeId));
        else await kv.set(STORE_KEY(storeId), JSON.stringify({ sum: 0, count: 0 }), TTL_SEC);
      } catch {
        /* ok */
      }
    }
    return toSummary(storeId, 0, 0);
  }
  storeMem.set(storeId, { sum, count });
  if (kv) {
    try {
      await kv.set(STORE_KEY(storeId), JSON.stringify({ sum, count }), TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
  return toSummary(storeId, sum, count);
}

/**
 * Stage 18: fold one new order rating into the store running average.
 */
export async function applyStoreRating(
  storeId: string,
  stars: number,
  kv?: RatingKv,
): Promise<StoreRatingSummary> {
  const cur = await loadStoreAgg(storeId, kv);
  return persistStoreAgg(storeId, cur.sum + stars, cur.count + 1, kv);
}

/**
 * Stage 37: reverse one rating from the store aggregate (best-effort).
 */
export async function reverseStoreRating(
  storeId: string,
  stars: number,
  kv?: RatingKv,
): Promise<StoreRatingSummary | null> {
  const cur = await loadStoreAgg(storeId, kv);
  if (cur.count <= 0) return null;
  const sum = Math.max(0, cur.sum - stars);
  const count = Math.max(0, cur.count - 1);
  return persistStoreAgg(storeId, sum, count, kv);
}

/** Statuses where the buyer may rate (post-delivery). */
export const RATEABLE_STATUSES = [
  'DELIVERED',
  'RETURN_REQUESTED',
  'RETURNED',
  'SETTLEMENT_PENDING',
  'SETTLED',
] as const;

export function isRateableStatus(status: string): boolean {
  return (RATEABLE_STATUSES as readonly string[]).includes(status);
}

/** Test helper. */
export function clearMemoryRatings(): void {
  mem.clear();
  storeMem.clear();
}
