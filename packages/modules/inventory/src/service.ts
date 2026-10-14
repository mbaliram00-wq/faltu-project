import { prisma } from '@faltu/db';
import type { InventoryLevel } from './types.js';
import type { Prisma } from '@faltu/db';
import { toInventoryLevel, type StockGroupRow } from './aggregate.js';

export async function getLevel(storeId: string, productId: string): Promise<InventoryLevel> {
  const grouped = await prisma.stockSlot.groupBy({
    by: ['status'],
    where: { storeId, productId },
    _sum: { quantity: true },
  });
  const rows: StockGroupRow[] = grouped.map((r) => ({
    status: r.status,
    _sum: { quantity: r._sum.quantity },
  }));
  return toInventoryLevel(storeId, productId, rows);
}

/** All product levels that have any StockSlot row for the store. */
export async function listStoreLevels(
  storeId: string,
  opts: {
    limit?: number;
    inStock?: boolean;
    maxAvailable?: number;
    minAvailable?: number;
    /** Stage 123: only lines with reserved > 0 */
    reservedOnly?: boolean;
    /** Stage 132: productId startsWith */
    productIdPrefix?: string;
    /** Stage 142 */
    sort?:
      | 'available_asc'
      | 'available_desc'
      | 'reserved_desc'
      | 'reserved_asc'
      | 'productId_asc'
      | 'productId_desc'
      | 'consumed_asc'
      | 'consumed_desc'
      | 'total_asc'
      | 'total_desc';
    /** Stage 152 */
    offset?: number;
    /** Stage 162: reserved ≤ maxReserved */
    maxReserved?: number;
    /** Stage 170: reserved ≥ minReserved */
    minReserved?: number;
    /** Stage 173: productId contains (case-insensitive) */
    q?: string;
    /** Stage 213: productId endsWith */
    productIdSuffix?: string;
    /** Stage 223: only lines with consumed > 0 */
    consumedOnly?: boolean;
    /** Stage 243: consumed ≥ minConsumed */
    minConsumed?: number;
    /** Stage 253: consumed ≤ maxConsumed */
    maxConsumed?: number;
    /** Stage 263: exact productId */
    productId?: string;
    /** Stage 273: available === 0 */
    zeroAvailable?: boolean;
    /** Stage 281: reserved === 0 */
    zeroReserved?: boolean;
    /** Stage 293: consumed === 0 */
    zeroConsumed?: boolean;
    /** Stage 301: exclude exact productId */
    excludeProductId?: string;
    /** Stage 313 */
    excludeProductIdPrefix?: string;
    /** Stage 321 */
    excludeProductIdSuffix?: string;
    /** Stage 333: productId does not contain (case-insensitive) */
    excludeProductIdContains?: string;
    /** Stage 353: available+reserved+consumed === 0 */
    zeroTotal?: boolean;
    /** Stage 373: available + reserved > 0 */
    hasStock?: boolean;
    /** Stage 393: available > 0 */
    positiveAvailable?: boolean;
    /** Stage 401: reserved > 0 */
    positiveReserved?: boolean;
    /** Stage 413: available+reserved+consumed ≥ minTotal */
    minTotal?: number;
    /** Stage 422: available+reserved+consumed ≤ maxTotal */
    maxTotal?: number;
    /** Stage 433: productId contains (case-insensitive) */
    productIdContains?: string;
    /** Stage 453: available === 0 (alias of zeroAvailable semantics) */
    notInStock?: boolean;
    /** Stage 478: available+reserved+consumed === N */
    exactTotal?: number;
    /** Stage 483: reserved === N */
    exactReserved?: number;
    /** Stage 484: available === N */
    exactAvailable?: number;
    /** Stage 485: consumed === N */
    exactConsumed?: number;
  } = {},
): Promise<InventoryLevel[]> {
  const grouped = await prisma.stockSlot.groupBy({
    by: ['productId', 'status'],
    where: { storeId },
    _sum: { quantity: true },
  });
  const byProduct = new Map<string, StockGroupRow[]>();
  for (const r of grouped) {
    const rows = byProduct.get(r.productId) ?? [];
    rows.push({ status: r.status, _sum: { quantity: r._sum.quantity } });
    byProduct.set(r.productId, rows);
  }
  let levels = [...byProduct.entries()].map(([productId, rows]) =>
    toInventoryLevel(storeId, productId, rows),
  );
  // Stage 85: only products with available > 0
  if (opts.inStock) {
    levels = levels.filter((l) => l.available > 0);
  }
  // Stage 273
  if (opts.zeroAvailable) {
    levels = levels.filter((l) => l.available === 0);
  }
  // Stage 453
  if (opts.notInStock) {
    levels = levels.filter((l) => l.available === 0);
  }
  // Stage 478
  if (opts.exactTotal !== undefined) {
    const n = Math.floor(Number(opts.exactTotal));
    if (Number.isFinite(n) && n >= 0) {
      levels = levels.filter(
        (l) => l.available + l.reserved + (l.consumed ?? 0) === n,
      );
    }
  }
  // Stage 483
  if (opts.exactReserved !== undefined) {
    const n = Math.floor(Number(opts.exactReserved));
    if (Number.isFinite(n) && n >= 0) {
      levels = levels.filter((l) => l.reserved === n);
    }
  }
  // Stage 484
  if (opts.exactAvailable !== undefined) {
    const n = Math.floor(Number(opts.exactAvailable));
    if (Number.isFinite(n) && n >= 0) {
      levels = levels.filter((l) => l.available === n);
    }
  }
  // Stage 485
  if (opts.exactConsumed !== undefined) {
    const n = Math.floor(Number(opts.exactConsumed));
    if (Number.isFinite(n) && n >= 0) {
      levels = levels.filter((l) => (l.consumed ?? 0) === n);
    }
  }
  // Stage 281
  if (opts.zeroReserved) {
    levels = levels.filter((l) => l.reserved === 0);
  }
  // Stage 293
  if (opts.zeroConsumed) {
    levels = levels.filter((l) => (l.consumed ?? 0) === 0);
  }
  // Stage 301
  if (opts.excludeProductId) {
    const ex = opts.excludeProductId.trim();
    if (ex) levels = levels.filter((l) => l.productId !== ex);
  }
  // Stage 313
  if (!opts.excludeProductId && opts.excludeProductIdPrefix) {
    const pref = opts.excludeProductIdPrefix.trim();
    if (pref) levels = levels.filter((l) => !l.productId.startsWith(pref));
  }
  // Stage 321
  if (!opts.excludeProductId && !opts.excludeProductIdPrefix && opts.excludeProductIdSuffix) {
    const suf = opts.excludeProductIdSuffix.trim();
    if (suf) levels = levels.filter((l) => !l.productId.endsWith(suf));
  }
  // Stage 333
  if (
    !opts.excludeProductId &&
    !opts.excludeProductIdPrefix &&
    !opts.excludeProductIdSuffix &&
    opts.excludeProductIdContains
  ) {
    const sub = opts.excludeProductIdContains.trim().toLowerCase();
    if (sub) levels = levels.filter((l) => !l.productId.toLowerCase().includes(sub));
  }
  // Stage 353
  if (opts.zeroTotal) {
    levels = levels.filter(
      (l) => l.available === 0 && l.reserved === 0 && (l.consumed ?? 0) === 0,
    );
  }
  // Stage 373
  if (opts.hasStock) {
    levels = levels.filter((l) => l.available + l.reserved > 0);
  }
  // Stage 393
  if (opts.positiveAvailable) {
    levels = levels.filter((l) => l.available > 0);
  }
  // Stage 401
  if (opts.positiveReserved) {
    levels = levels.filter((l) => l.reserved > 0);
  }
  // Stage 413/422
  if (opts.minTotal !== undefined) {
    const min = Math.floor(Number(opts.minTotal));
    if (Number.isFinite(min) && min >= 0) {
      levels = levels.filter(
        (l) => l.available + l.reserved + (l.consumed ?? 0) >= min,
      );
    }
  }
  if (opts.maxTotal !== undefined) {
    const max = Math.floor(Number(opts.maxTotal));
    if (Number.isFinite(max) && max >= 0) {
      levels = levels.filter(
        (l) => l.available + l.reserved + (l.consumed ?? 0) <= max,
      );
    }
  }
  // Stage 433
  if (opts.productIdContains) {
    const sub = opts.productIdContains.trim().toLowerCase();
    if (sub) levels = levels.filter((l) => l.productId.toLowerCase().includes(sub));
  }
  // Stage 92: low-stock — available ≤ maxAvailable
  if (opts.maxAvailable !== undefined) {
    const max = Math.floor(Number(opts.maxAvailable));
    if (Number.isFinite(max) && max >= 0) {
      levels = levels.filter((l) => l.available <= max);
    }
  }
  // Stage 109: available ≥ minAvailable
  if (opts.minAvailable !== undefined) {
    const min = Math.floor(Number(opts.minAvailable));
    if (Number.isFinite(min) && min >= 0) {
      levels = levels.filter((l) => l.available >= min);
    }
  }
  // Stage 123: reserved stock present
  if (opts.reservedOnly) {
    levels = levels.filter((l) => l.reserved > 0);
  }
  // Stage 223
  if (opts.consumedOnly) {
    levels = levels.filter((l) => (l.consumed ?? 0) > 0);
  }
  // Stage 243/253
  if (opts.minConsumed !== undefined) {
    const min = Math.floor(Number(opts.minConsumed));
    if (Number.isFinite(min) && min >= 0) {
      levels = levels.filter((l) => (l.consumed ?? 0) >= min);
    }
  }
  if (opts.maxConsumed !== undefined) {
    const max = Math.floor(Number(opts.maxConsumed));
    if (Number.isFinite(max) && max >= 0) {
      levels = levels.filter((l) => (l.consumed ?? 0) <= max);
    }
  }
  // Stage 162
  if (opts.maxReserved !== undefined) {
    const max = Math.floor(Number(opts.maxReserved));
    if (Number.isFinite(max) && max >= 0) {
      levels = levels.filter((l) => l.reserved <= max);
    }
  }
  // Stage 170
  if (opts.minReserved !== undefined) {
    const min = Math.floor(Number(opts.minReserved));
    if (Number.isFinite(min) && min >= 0) {
      levels = levels.filter((l) => l.reserved >= min);
    }
  }
  // Stage 263: exact productId
  if (opts.productId) {
    levels = levels.filter((l) => l.productId === opts.productId);
  }
  // Stage 132: productId prefix
  if (!opts.productId && opts.productIdPrefix) {
    const pref = opts.productIdPrefix.trim();
    if (pref) {
      levels = levels.filter((l) => l.productId.startsWith(pref));
    }
  }
  // Stage 173: productId contains
  if (opts.q) {
    const q = opts.q.trim().toLowerCase();
    if (q) {
      levels = levels.filter((l) => l.productId.toLowerCase().includes(q));
    }
  }
  // Stage 213
  if (!opts.productId && !opts.productIdPrefix && opts.productIdSuffix) {
    const suf = opts.productIdSuffix.trim();
    if (suf) {
      levels = levels.filter((l) => l.productId.endsWith(suf));
    }
  }
  // Stage 142: sort
  if (opts.sort === 'available_asc') {
    levels = [...levels].sort((a, b) => a.available - b.available);
  } else if (opts.sort === 'available_desc') {
    levels = [...levels].sort((a, b) => b.available - a.available);
  } else if (opts.sort === 'reserved_desc') {
    levels = [...levels].sort((a, b) => b.reserved - a.reserved);
  } else if (opts.sort === 'reserved_asc') {
    levels = [...levels].sort((a, b) => a.reserved - b.reserved);
  } else if (opts.sort === 'productId_asc') {
    levels = [...levels].sort((a, b) =>
      a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0,
    );
  } else if (opts.sort === 'productId_desc') {
    levels = [...levels].sort((a, b) =>
      a.productId > b.productId ? -1 : a.productId < b.productId ? 1 : 0,
    );
  } else if (opts.sort === 'consumed_asc') {
    levels = [...levels].sort((a, b) => (a.consumed ?? 0) - (b.consumed ?? 0));
  } else if (opts.sort === 'consumed_desc') {
    levels = [...levels].sort((a, b) => (b.consumed ?? 0) - (a.consumed ?? 0));
  } else if (opts.sort === 'total_asc') {
    // Stage 470
    levels = [...levels].sort(
      (a, b) =>
        a.available + a.reserved + (a.consumed ?? 0) -
        (b.available + b.reserved + (b.consumed ?? 0)),
    );
  } else if (opts.sort === 'total_desc') {
    levels = [...levels].sort(
      (a, b) =>
        b.available + b.reserved + (b.consumed ?? 0) -
        (a.available + a.reserved + (a.consumed ?? 0)),
    );
  }
  // Stage 152: offset then limit
  if (opts.offset !== undefined) {
    const off = Math.floor(Number(opts.offset));
    if (Number.isFinite(off) && off > 0) {
      levels = levels.slice(Math.min(10_000, off));
    }
  }
  // Stage 79: optional cap
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      levels = levels.slice(0, Math.min(500, n));
    }
  }
  return levels;
}

/** Move qty from AVAILABLE → HARD for one product. Returns false if not enough stock. */
export async function reserve(productId: string, storeId: string, quantity: number): Promise<boolean> {
  return reserveLines(storeId, [{ productId, quantity }]);
}

function mergeLines(lines: { productId: string; quantity: number }[]): Map<string, number> | null {
  const merged = new Map<string, number>();
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) return null;
    merged.set(line.productId, (merged.get(line.productId) ?? 0) + line.quantity);
  }
  return merged.size === 0 ? null : merged;
}

/**
 * Atomic multi-line HARD reserve (all-or-nothing).
 * Merges duplicate productIds. Rejects non-positive quantities.
 */
export async function reserveLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        // Atomic conditional decrement — concurrent reserves cannot oversell
        const dec = await tx.stockSlot.updateMany({
          where: {
            storeId,
            productId,
            status: 'AVAILABLE',
            quantity: { gte: quantity },
          },
          data: { quantity: { decrement: quantity } },
        });
        if (dec.count !== 1) throw new Error('Insufficient stock');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'HARD' } },
          create: { storeId, productId, quantity, status: 'HARD' },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** HARD → AVAILABLE for one product. */
export async function release(productId: string, storeId: string, quantity: number): Promise<boolean> {
  return releaseLines(storeId, [{ productId, quantity }]);
}

/** Atomic multi-line HARD → AVAILABLE (all-or-nothing). */
export async function releaseLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const hard = await tx.stockSlot.findFirst({ where: { storeId, productId, status: 'HARD' } });
        if (!hard || hard.quantity < quantity) throw new Error('Insufficient reserved stock');
        await tx.stockSlot.update({ where: { id: hard.id }, data: { quantity: { decrement: quantity } } });
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
          create: { storeId, productId, quantity, status: 'AVAILABLE' },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** Increment AVAILABLE for one product (receiving stock). */
export async function restock(productId: string, storeId: string, quantity: number): Promise<boolean> {
  return restockLines(storeId, [{ productId, quantity }]);
}

/** Atomic multi-line AVAILABLE increment (all-or-nothing). */
export async function restockLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
          create: { storeId, productId, quantity, status: 'AVAILABLE' },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Cycle count: physical on-hand for submitted lines only.
 * AVAILABLE becomes max(0, countedQty − SOFT − HARD). Reserved rows stay.
 * Uncounted lines untouched. ponytail: no count-session table; draft is client-side.
 */
export async function countLines(
  storeId: string,
  lines: { productId: string; countedQty: number }[],
): Promise<boolean> {
  if (lines.length === 0 || lines.length > 50) return false;
  const seen = new Set<string>();
  for (const line of lines) {
    if (!Number.isInteger(line.countedQty) || line.countedQty < 0) return false;
    if (seen.has(line.productId)) return false;
    seen.add(line.productId);
  }

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const { productId, countedQty } of lines) {
        const prev = await tx.stockSlot.findUnique({
          where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
          select: { quantity: true },
        });
        const heldRows = (await tx.stockSlot.findMany({
          where: { storeId, productId, status: { in: ['SOFT', 'HARD'] } },
          select: { quantity: true },
        })) ?? [];
        const held = heldRows.reduce((n, r) => n + r.quantity, 0);
        const available = Math.max(0, countedQty - held);
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
          create: { storeId, productId, quantity: available, status: 'AVAILABLE' },
          update: { quantity: available },
        });
        await tx.inventoryAdjustment.create({
          data: { storeId, productId, fromQty: prev?.quantity ?? 0, toQty: available, delta: available - (prev?.quantity ?? 0) },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** Recent count audit rows for this store (`createdAt` desc, capped). */
export async function listAdjustments(storeId: string, limit = 50) {
  return prisma.inventoryAdjustment.findMany({
    where: { storeId },
    orderBy: { createdAt: 'desc' },
    take: Math.max(1, Math.min(200, limit)),
  });
}

/** HARD → CONSUMED (fulfilled; not returned to AVAILABLE). */
export async function consume(productId: string, storeId: string, quantity: number): Promise<boolean> {
  return consumeLines(storeId, [{ productId, quantity }]);
}

/** Atomic multi-line HARD → CONSUMED (all-or-nothing). */
export async function consumeLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const hard = await tx.stockSlot.findFirst({ where: { storeId, productId, status: 'HARD' } });
        if (!hard || hard.quantity < quantity) throw new Error('Insufficient reserved stock');
        await tx.stockSlot.update({ where: { id: hard.id }, data: { quantity: { decrement: quantity } } });
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'CONSUMED' } },
          create: { storeId, productId, quantity, status: 'CONSUMED' },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** Soft-hold TTL — cart add holds stock this long before checkout (CONTEXT StockSlot). */
export const SOFT_HOLD_MS = 60_000;

/**
 * Lazy expiry — no timer job; any SOFT entry point sweeps rows whose hold
 * lapsed, returning quantity to AVAILABLE. Mirrors offer expiry.
 */
export async function expireSoftReservations(now: Date = new Date()): Promise<number> {
  const expired = await prisma.stockSlot.findMany({
    where: { status: 'SOFT', reservedUntil: { lt: now } },
    select: { id: true, productId: true, storeId: true, quantity: true },
  });
  if (expired.length === 0) return 0;
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    for (const row of expired) {
      // Decrement in place, then delete the emptied SOFT row — never flip the
      // row's status, or the (storeId, productId, status) unique key collides
      // with the AVAILABLE row that still exists (qty 0).
      const dec = await tx.stockSlot.updateMany({
        where: { id: row.id, quantity: { gte: row.quantity } },
        data: { quantity: { decrement: row.quantity }, reservedUntil: null },
      });
      if (dec.count !== 1) continue; // concurrent expirer already drained this row
      await tx.stockSlot.deleteMany({ where: { id: row.id, quantity: 0 } });
      await tx.stockSlot.upsert({
        where: {
          storeId_productId_status: { storeId: row.storeId, productId: row.productId, status: 'AVAILABLE' },
        },
        create: {
          storeId: row.storeId,
          productId: row.productId,
          quantity: row.quantity,
          status: 'AVAILABLE',
        },
        update: { quantity: { increment: row.quantity } },
      });
    }
  });
  return expired.length;
}

/**
 * Atomic multi-line cart-add hold: AVAILABLE → SOFT with reservedUntil TTL
 * (all-or-nothing). Same conditional-decrement pattern as reserveLines.
 */
export async function softReserveLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  ttlMs: number = SOFT_HOLD_MS,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;

  await expireSoftReservations();
  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const dec = await tx.stockSlot.updateMany({
          where: {
            storeId,
            productId,
            status: 'AVAILABLE',
            quantity: { gte: quantity },
          },
          data: { quantity: { decrement: quantity } },
        });
        if (dec.count !== 1) throw new Error('Insufficient stock');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'SOFT' } },
          create: {
            storeId,
            productId,
            quantity,
            status: 'SOFT',
            reservedUntil: new Date(Date.now() + ttlMs),
          },
          update: {
            quantity: { increment: quantity },
            reservedUntil: new Date(Date.now() + ttlMs),
          },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** Atomic multi-line SOFT → HARD at checkout (all-or-nothing). */
export async function promoteLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;

  await expireSoftReservations();
  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const dec = await tx.stockSlot.updateMany({
          where: {
            storeId,
            productId,
            status: 'SOFT',
            quantity: { gte: quantity },
          },
          data: { quantity: { decrement: quantity }, reservedUntil: null },
        });
        if (dec.count !== 1) throw new Error('No soft hold');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'HARD' } },
          create: { storeId, productId, quantity, status: 'HARD' },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** Atomic multi-line SOFT → AVAILABLE (cart abandon / line removal). */
export async function releaseSoftLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const dec = await tx.stockSlot.updateMany({
          where: {
            storeId,
            productId,
            status: 'SOFT',
            quantity: { gte: quantity },
          },
          data: { quantity: { decrement: quantity }, reservedUntil: null },
        });
        if (dec.count !== 1) throw new Error('No soft hold');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status: { storeId, productId, status: 'AVAILABLE' } },
          create: { storeId, productId, quantity, status: 'AVAILABLE' },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}
