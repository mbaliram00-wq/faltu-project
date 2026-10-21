import { prisma } from '@faltu/db';
import type { InventoryLevel } from './types.js';
import type { Prisma } from '@faltu/db';
import { toInventoryLevel, type StockGroupRow } from './aggregate.js';

export async function getLevel(storeId: string, productId: string): Promise<InventoryLevel> {
  // Lazy sweep: expired soft holds must return to AVAILABLE even with no reserve/promote traffic.
  try { await expireSoftReservations(); } catch { /* best-effort; read path must not fail */ }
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
  opts: { limit?: number } = {},
): Promise<InventoryLevel[]> {
  try { await expireSoftReservations(); } catch { /* best-effort */ }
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
  const levels = [...byProduct.entries()].map(([productId, rows]) =>
    toInventoryLevel(storeId, productId, rows),
  );
  // Stage 79 — optional cap. shortcut: query-filter zoo (35 filter/sort opts,
  // Stage 85–485) deleted 2026-10 — zero consumers ever sent one; if a filter
  // UI returns, do it as WHERE clauses, not post-groupBy JS filtering.
  if (opts.limit !== undefined) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      return levels.slice(0, Math.min(500, n));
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
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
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
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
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
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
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
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          select: { quantity: true },
        });
        const heldRows = (await tx.stockSlot.findMany({
          where: { storeId, productId, status: { in: ['SOFT', 'HARD'] } },
          select: { quantity: true },
        })) ?? [];
        const held = heldRows.reduce((n, r) => n + r.quantity, 0);
        const available = Math.max(0, countedQty - held);
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity: available, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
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
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'CONSUMED', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'CONSUMED', holderKey: SHARED_HOLDER },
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
 * holderKey semantics: every SOFT hold is owned by one holder — the buyer's
 * userId for cart holds, AuthPayload.sub for staff holds. holderKey "" is the
 * shared bucket used by non-hold rows (AVAILABLE/HARD/CONSUMED). Per-holder
 * rows let a stale cart's hold expire without touching a live cart's hold.
 */
const SHARED_HOLDER = '';

/**
 * Lazy expiry — no timer job; any SOFT entry point sweeps rows whose hold
 * lapsed, returning quantity to AVAILABLE. Per-holder rows make each cart's
 * TTL independent (no shared-row TTL extension by other carts).
 */
export async function expireSoftReservations(now: Date = new Date()): Promise<number> {
  const expired = await prisma.stockSlot.findMany({
    where: { status: 'SOFT', reservedUntil: { lt: now } },
    select: { id: true, productId: true, storeId: true, quantity: true },
    take: 500,
  });
  if (expired.length === 0) return 0;
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    for (const row of expired) {
      // Decrement in place, then delete the emptied SOFT row — never flip the
      // row's status, or the (storeId, productId, status, holderKey) unique
      // key collides with the AVAILABLE row that still exists (qty 0).
      const dec = await tx.stockSlot.updateMany({
        where: { id: row.id, quantity: { gte: row.quantity } },
        data: { quantity: { decrement: row.quantity }, reservedUntil: null },
      });
      if (dec.count !== 1) continue; // concurrent expirer already drained this row
      await tx.stockSlot.deleteMany({ where: { id: row.id, quantity: 0 } });
      await tx.stockSlot.upsert({
        where: {
          storeId_productId_status_holderKey: { storeId: row.storeId, productId: row.productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
        },
        create: {
          storeId: row.storeId,
          productId: row.productId,
          quantity: row.quantity,
          status: 'AVAILABLE',
          holderKey: SHARED_HOLDER,
        },
        update: { quantity: { increment: row.quantity } },
      });
    }
  });
  return expired.length;
}

/**
 * Atomic multi-line cart-add hold: AVAILABLE → own SOFT row with reservedUntil
 * TTL (all-or-nothing). Same conditional-decrement pattern as reserveLines.
 */
export async function softReserveLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  ttlMs: number = SOFT_HOLD_MS,
  holderKey: string = SHARED_HOLDER,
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
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'SOFT', holderKey } },
          create: {
            storeId,
            productId,
            quantity,
            status: 'SOFT',
            holderKey,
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

/**
 * Atomic multi-line SOFT → HARD at checkout (all-or-nothing). Only the
 * holder's own rows sell — another cart's live hold is never drained. When the
 * holder has no/insufficient hold (e.g. lapse), this returns false and the
 * caller falls back to a fresh HARD reserve.
 */
export async function promoteLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey: string = SHARED_HOLDER,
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
            holderKey,
            quantity: { gte: quantity },
          },
          data: { quantity: { decrement: quantity }, reservedUntil: null },
        });
        if (dec.count !== 1) throw new Error('No soft hold');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** Atomic multi-line own-holder SOFT → AVAILABLE (cart abandon / line removal). */
export async function releaseSoftLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey: string = SHARED_HOLDER,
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
            holderKey,
            quantity: { gte: quantity },
          },
          data: { quantity: { decrement: quantity }, reservedUntil: null },
        });
        if (dec.count !== 1) throw new Error('No soft hold');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
    });
    return true;
  } catch {
    return false;
  }
}
