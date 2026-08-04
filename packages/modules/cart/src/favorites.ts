/** Stage 19 lite: buyer favorites — Redis `werone:favorites:{userId}` + memory fallback. */

export interface FavoriteLine {
  productId: string;
  storeId: string;
  addedAt: string;
  /** Stage 36: resolved product name when catalog hook wired; null if unknown. */
  name?: string | null;
}

export interface FavoritesList {
  userId: string;
  items: FavoriteLine[];
  updatedAt: string;
}

/** Same surface as cart KV (get/set/del). */
export interface FavoritesKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

const PREFIX = 'werone:favorites:';
const TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days
export const MAX_FAVORITES = 50;

const memory = new Map<string, FavoritesList>();
let kv: FavoritesKv | null = null;

export function configureFavoritesKv(adapter: FavoritesKv | null): void {
  kv = adapter;
}

function key(userId: string): string {
  return `${PREFIX}${userId}`;
}

function empty(userId: string): FavoritesList {
  return {
    userId,
    items: [],
    updatedAt: new Date().toISOString(),
  };
}

function parse(userId: string, raw: string | null): FavoritesList | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as FavoritesList;
    if (!data || typeof data !== 'object') return null;
    const items = Array.isArray(data.items)
      ? data.items
          .map((i) => ({
            productId: String(i.productId ?? ''),
            storeId: String(i.storeId ?? ''),
            addedAt: String(i.addedAt ?? new Date().toISOString()),
          }))
          .filter((i) => i.productId && i.storeId)
      : [];
    return {
      userId,
      items,
      updatedAt: data.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function listFavorites(
  userId: string,
  opts: {
    storeId?: string;
    limit?: number;
    offset?: number;
    q?: string;
    sort?:
      | 'newest'
      | 'productId_asc'
      | 'productId_desc'
      | 'storeId_asc'
      | 'storeId_desc'
      | 'addedAt_asc'
      | 'addedAt_desc';
    /** Stage 151 */
    productIdPrefix?: string;
    /** Stage 174 */
    storeIdPrefix?: string;
    /** Stage 234 */
    storeIdSuffix?: string;
    /** Stage 254 */
    productIdSuffix?: string;
    /** Stage 274 */
    productId?: string;
    /** Stage 294 */
    excludeProductId?: string;
    /** Stage 314 */
    excludeStoreId?: string;
    /** Stage 334 */
    excludeStoreIdPrefix?: string;
    /** Stage 354 */
    excludeStoreIdSuffix?: string;
    /** Stage 374 */
    excludeStoreIdContains?: string;
    /** Stage 394 */
    excludeProductIdContains?: string;
    /** Stage 414 */
    productIdContains?: string;
    /** Stage 434 */
    storeIdContains?: string;
    /** Stage 472 */
    excludeProductIdPrefix?: string;
    /** Stage 473 */
    excludeProductIdSuffix?: string;
  } = {},
): Promise<FavoritesList> {
  let list: FavoritesList;
  if (kv) {
    try {
      const fromKv = parse(userId, await kv.get(key(userId)));
      if (fromKv) {
        memory.set(userId, fromKv);
        list = fromKv;
      } else {
        list = memory.get(userId) ?? empty(userId);
      }
    } catch {
      list = memory.get(userId) ?? empty(userId);
    }
  } else {
    list = memory.get(userId) ?? empty(userId);
  }
  let items = list.items;
  // Stage 47: optional store filter
  if (opts.storeId) {
    const storeId = opts.storeId;
    items = items.filter((i) => i.storeId === storeId);
  }
  // Stage 174: storeId prefix
  if (!opts.storeId && opts.storeIdPrefix) {
    const pref = opts.storeIdPrefix.trim();
    if (pref) {
      items = items.filter((i) => i.storeId.startsWith(pref));
    }
  }
  // Stage 234
  if (!opts.storeId && !opts.storeIdPrefix && opts.storeIdSuffix) {
    const suf = opts.storeIdSuffix.trim();
    if (suf) {
      items = items.filter((i) => i.storeId.endsWith(suf));
    }
  }
  // Stage 97: productId substring (pre-name; names filtered after join)
  if (opts.q) {
    const q = opts.q.trim().toLowerCase();
    if (q) {
      items = items.filter((i) => i.productId.toLowerCase().includes(q));
    }
  }
  // Stage 274 exact productId
  if (opts.productId) {
    items = items.filter((i) => i.productId === opts.productId);
  }
  // Stage 294
  if (!opts.productId && opts.excludeProductId) {
    const ex = opts.excludeProductId.trim();
    if (ex) items = items.filter((i) => i.productId !== ex);
  }
  // Stage 314
  if (opts.excludeStoreId) {
    const ex = opts.excludeStoreId.trim();
    if (ex) items = items.filter((i) => i.storeId !== ex);
  }
  // Stage 334
  if (!opts.excludeStoreId && opts.excludeStoreIdPrefix) {
    const pref = opts.excludeStoreIdPrefix.trim();
    if (pref) items = items.filter((i) => !i.storeId.startsWith(pref));
  }
  // Stage 354
  if (!opts.excludeStoreId && !opts.excludeStoreIdPrefix && opts.excludeStoreIdSuffix) {
    const suf = opts.excludeStoreIdSuffix.trim();
    if (suf) items = items.filter((i) => !i.storeId.endsWith(suf));
  }
  // Stage 374
  if (
    !opts.excludeStoreId &&
    !opts.excludeStoreIdPrefix &&
    !opts.excludeStoreIdSuffix &&
    opts.excludeStoreIdContains
  ) {
    const sub = opts.excludeStoreIdContains.trim().toLowerCase();
    if (sub) items = items.filter((i) => !i.storeId.toLowerCase().includes(sub));
  }
  // Stage 394
  if (!opts.productId && !opts.excludeProductId && opts.excludeProductIdContains) {
    const sub = opts.excludeProductIdContains.trim().toLowerCase();
    if (sub) items = items.filter((i) => !i.productId.toLowerCase().includes(sub));
  }
  // Stage 472
  if (!opts.productId && !opts.excludeProductId && opts.excludeProductIdPrefix) {
    const pref = opts.excludeProductIdPrefix.trim();
    if (pref) items = items.filter((i) => !i.productId.startsWith(pref));
  }
  // Stage 473
  if (
    !opts.productId &&
    !opts.excludeProductId &&
    !opts.excludeProductIdPrefix &&
    opts.excludeProductIdSuffix
  ) {
    const suf = opts.excludeProductIdSuffix.trim();
    if (suf) items = items.filter((i) => !i.productId.endsWith(suf));
  }
  // Stage 414
  if (!opts.productId && opts.productIdContains) {
    const sub = opts.productIdContains.trim().toLowerCase();
    if (sub) items = items.filter((i) => i.productId.toLowerCase().includes(sub));
  }
  // Stage 434
  if (!opts.storeId && opts.storeIdContains) {
    const sub = opts.storeIdContains.trim().toLowerCase();
    if (sub) items = items.filter((i) => i.storeId.toLowerCase().includes(sub));
  }
  // Stage 151: productId prefix
  if (!opts.productId && opts.productIdPrefix) {
    const pref = opts.productIdPrefix.trim();
    if (pref) {
      items = items.filter((i) => i.productId.startsWith(pref));
    }
  }
  // Stage 254
  if (!opts.productId && !opts.productIdPrefix && opts.productIdSuffix) {
    const suf = opts.productIdSuffix.trim();
    if (suf) {
      items = items.filter((i) => i.productId.endsWith(suf));
    }
  }
  // Stage 113/133/194: sort (default newest = existing order)
  if (opts.sort === 'productId_asc') {
    items = [...items].sort((a, b) =>
      a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0,
    );
  } else if (opts.sort === 'productId_desc') {
    items = [...items].sort((a, b) =>
      a.productId > b.productId ? -1 : a.productId < b.productId ? 1 : 0,
    );
  } else if (opts.sort === 'storeId_asc') {
    items = [...items].sort((a, b) =>
      a.storeId < b.storeId ? -1 : a.storeId > b.storeId ? 1 : 0,
    );
  } else if (opts.sort === 'storeId_desc') {
    items = [...items].sort((a, b) =>
      a.storeId > b.storeId ? -1 : a.storeId < b.storeId ? 1 : 0,
    );
  } else if (opts.sort === 'addedAt_asc') {
    items = [...items].sort((a, b) =>
      a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : 0,
    );
  } else if (opts.sort === 'addedAt_desc') {
    items = [...items].sort((a, b) =>
      a.addedAt > b.addedAt ? -1 : a.addedAt < b.addedAt ? 1 : 0,
    );
  }
  // Stage 69: optional offset skip
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      items = items.slice(Math.min(10_000, off));
    }
  }
  // Stage 61: optional limit (newest-first order already in list)
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      items = items.slice(0, Math.min(200, n));
    }
  }
  return { ...list, items };
}

/** Stage 36: map of productId → display name. */
export type ProductNameResolver = (
  productIds: string[],
) => Promise<Record<string, string>>;

/**
 * Stage 36 lite: list favorites and attach product names when resolver provided.
 * Missing ids get `name: null` (UI can fall back to short id).
 */
export async function listFavoritesWithNames(
  userId: string,
  resolveNames?: ProductNameResolver,
  opts: {
    storeId?: string;
    limit?: number;
    offset?: number;
    q?: string;
    sort?:
      | 'newest'
      | 'productId_asc'
      | 'productId_desc'
      | 'storeId_asc'
      | 'storeId_desc'
      | 'addedAt_asc'
      | 'addedAt_desc';
    /** Stage 151 */
    productIdPrefix?: string;
    /** Stage 174 */
    storeIdPrefix?: string;
    /** Stage 234 */
    storeIdSuffix?: string;
    /** Stage 254 */
    productIdSuffix?: string;
    /** Stage 274 */
    productId?: string;
    /** Stage 294 */
    excludeProductId?: string;
    /** Stage 314 */
    excludeStoreId?: string;
    /** Stage 334 */
    excludeStoreIdPrefix?: string;
    /** Stage 354 */
    excludeStoreIdSuffix?: string;
    /** Stage 374 */
    excludeStoreIdContains?: string;
    /** Stage 394 */
    excludeProductIdContains?: string;
    /** Stage 414 */
    productIdContains?: string;
    /** Stage 434 */
    storeIdContains?: string;
    /** Stage 472 */
    excludeProductIdPrefix?: string;
    /** Stage 473 */
    excludeProductIdSuffix?: string;
  } = {},
): Promise<FavoritesList> {
  // Stage 97: when q set, load full list (store only), resolve names, filter, then page
  const nameQ = opts.q?.trim().toLowerCase() ?? '';
  const listOpts = nameQ
    ? { ...opts, q: undefined, limit: undefined, offset: undefined }
    : opts;
  const list = await listFavorites(userId, listOpts);
  if (!resolveNames || list.items.length === 0) {
    // No names: fall back to productId filter via listFavorites q path
    if (nameQ) {
      return listFavorites(userId, opts);
    }
    return {
      ...list,
      items: list.items.map((i) => ({ ...i, name: i.name ?? null })),
    };
  }
  let names: Record<string, string> = {};
  try {
    names = await resolveNames(list.items.map((i) => i.productId));
  } catch {
    names = {};
  }
  let items = list.items.map((i) => ({
    ...i,
    name: names[i.productId] ?? null,
  }));
  if (nameQ) {
    items = items.filter(
      (i) =>
        (i.name && i.name.toLowerCase().includes(nameQ)) ||
        i.productId.toLowerCase().includes(nameQ),
    );
    if (opts.offset !== undefined) {
      const off = Math.floor(Number(opts.offset));
      if (Number.isFinite(off) && off > 0) {
        items = items.slice(Math.min(10_000, off));
      }
    }
    if (opts.limit !== undefined) {
      const n = Math.floor(Number(opts.limit));
      if (Number.isFinite(n) && n >= 1) {
        items = items.slice(0, Math.min(200, n));
      }
    }
  }
  return { ...list, items };
}

async function persist(list: FavoritesList): Promise<FavoritesList> {
  memory.set(list.userId, list);
  if (kv) {
    try {
      if (list.items.length === 0) {
        await kv.del(key(list.userId));
      } else {
        await kv.set(key(list.userId), JSON.stringify(list), TTL_SECONDS);
      }
    } catch {
      /* memory still holds */
    }
  }
  return list;
}

/**
 * Add product to favorites. Idempotent if same productId already present
 * (updates storeId + bumps to front).
 */
export async function addFavorite(
  userId: string,
  storeId: string,
  productId: string,
): Promise<FavoritesList> {
  const cur = await listFavorites(userId);
  const rest = cur.items.filter((i) => i.productId !== productId);
  const next: FavoriteLine = {
    productId,
    storeId,
    addedAt: new Date().toISOString(),
  };
  const items = [next, ...rest].slice(0, MAX_FAVORITES);
  return persist({
    userId,
    items,
    updatedAt: new Date().toISOString(),
  });
}

export async function removeFavorite(
  userId: string,
  productId: string,
): Promise<FavoritesList> {
  const cur = await listFavorites(userId);
  return persist({
    userId,
    items: cur.items.filter((i) => i.productId !== productId),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Stage 30 lite: remove all favorites for the user.
 * Returns how many items were cleared + empty list.
 */
export async function clearFavorites(
  userId: string,
): Promise<FavoritesList & { cleared: number }> {
  const cur = await listFavorites(userId);
  const cleared = cur.items.length;
  const list = await persist({
    userId,
    items: [],
    updatedAt: new Date().toISOString(),
  });
  return { ...list, cleared };
}

/** Test helper. */
export function _resetFavoritesForTests(): void {
  memory.clear();
  kv = null;
}
