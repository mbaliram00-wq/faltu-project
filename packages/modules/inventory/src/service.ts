import { prisma } from '@faltu/db';
import type { InventoryLevel } from './types.js';
import type { Prisma } from '@faltu/db';
import { toInventoryLevel, type StockGroupRow } from './aggregate.js';
import { createHash } from 'node:crypto';
import { conflict } from '@faltu/utils/error';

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
  opts: { limit?: number; productIds?: string[] } = {},
): Promise<InventoryLevel[]> {
  const where: { storeId: string; productId?: { in: string[] } } = { storeId };
  if (Array.isArray(opts.productIds)) {
    const ids = [...new Set(opts.productIds.filter((x) => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()))].slice(0, 100);
    if (ids.length === 0) return [];
    where.productId = { in: ids };
  }
  const grouped = await prisma.stockSlot.groupBy({
    by: ['productId', 'status'],
    where,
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
  if (opts.limit !== undefined && !opts.productIds) {
    const n = Math.floor(Number(opts.limit));
    if (Number.isFinite(n) && n >= 1) {
      return levels.slice(0, Math.min(500, n));
    }
  }
  return levels;
}

export async function storeInventorySummary(
  storeId: string,
  lowThreshold = 5,
): Promise<{ storeId: string; totalProducts: number; outCount: number; lowCount: number }> {
  const grouped = await prisma.stockSlot.groupBy({
    by: ['productId', 'status'],
    where: { storeId },
    _sum: { quantity: true },
  });
  const byProduct = new Map<string, number>();
  for (const r of grouped) {
    if (r.status === 'AVAILABLE') byProduct.set(r.productId, (byProduct.get(r.productId) ?? 0) + (r._sum.quantity ?? 0));
  }
  // Products with no AVAILABLE row but other slot types still count as tracked.
  const tracked = new Set(grouped.map((r) => r.productId));
  let outCount = 0;
  let lowCount = 0;
  for (const pid of tracked) {
    const avail = byProduct.get(pid) ?? 0;
    if (avail <= 0) outCount++;
    else if (avail <= lowThreshold) lowCount++;
  }
  return { storeId, totalProducts: tracked.size, outCount, lowCount };
}

function mergeLines(lines: { productId: string; quantity: number }[]): Map<string, number> | null {
  const merged = new Map<string, number>();
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) return null;
    merged.set(line.productId, (merged.get(line.productId) ?? 0) + line.quantity);
  }
  return merged.size === 0 ? null : merged;
}

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

/**
 * Durable idempotency: when an `operationKey` is supplied, the mutation and a
 * `StockOperation` journal row commit in the same transaction. A retry with the
 * same key replays the recorded outcome instead of re-applying the movement.
 * No key → legacy behaviour (Redis/HTTP layer owns idempotency).
 */
async function replayIfCommitted(operationKey: string | undefined, requestHash: string): Promise<boolean | null> {
  // A committed op replays only for the SAME request body: a different body
  // reusing the key must not inherit the recorded outcome.
  if (!operationKey) return null;
  const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey }, select: { status: true, response: true, requestHash: true } });
  if (row?.status === 'committed' && row.requestHash === requestHash) {
    return (row.response as { ok?: boolean } | null)?.ok ?? true;
  }
  if (row?.status === 'committed') {
    throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
  }
  return null;
}

async function recordOperation(
  tx: Prisma.TransactionClient,
  operationKey: string | undefined,
  storeId: string,
  kind: string,
  requestHash: string,
): Promise<void> {
  if (!operationKey) return;
  const delegate = (tx as unknown as { stockOperation?: { create: (a: unknown) => Promise<unknown> } }).stockOperation;
  if (!delegate) return;
  await delegate.create({
    data: { operationKey, storeId, kind, status: 'committed', requestHash, response: { ok: true } },
  });
}

export async function reserve(productId: string, storeId: string, quantity: number, operationKey?: string): Promise<boolean> {
  return reserveLines(storeId, [{ productId, quantity }], undefined, operationKey);
}

export async function reserveLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  _holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()] }));

  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const dec = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'AVAILABLE', quantity: { gte: quantity } },
          data: { quantity: { decrement: quantity } },
        });
        if (dec.count !== 1) throw new Error('Insufficient stock');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'reserve', hash);
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey } }) ?? null;
      if (row?.status === 'committed' && row.requestHash !== hash) {
        throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
      }
      if (row?.status === 'committed') {
        return (row.response as { ok?: boolean } | null)?.ok ?? true;
      }
    }
    return false;
  }
}

export async function release(productId: string, storeId: string, quantity: number, operationKey?: string): Promise<boolean> {
  return releaseLines(storeId, [{ productId, quantity }], undefined, operationKey);
}

export async function releaseLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  _holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()] }));

  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const hard = await tx.stockSlot.findFirst({ where: { storeId, productId, status: 'HARD' } });
        if (!hard || hard.quantity < quantity) throw new Error('Insufficient reserved stock');
        const decHard = await tx.stockSlot.updateMany({ where: { id: hard.id, quantity: { gte: quantity } }, data: { quantity: { decrement: quantity } } });
        if (decHard.count !== 1) throw new Error('Insufficient reserved stock');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'release', hash);
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey } }) ?? null;
      if (row?.status === 'committed' && row.requestHash !== hash) {
        throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
      }
      if (row?.status === 'committed') {
        return (row.response as { ok?: boolean } | null)?.ok ?? true;
      }
    }
    return false;
  }
}

export async function restock(productId: string, storeId: string, quantity: number, operationKey?: string): Promise<boolean> {
  return restockLines(storeId, [{ productId, quantity }], undefined, operationKey);
}

export async function restockLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  _holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()] }));

  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'restock', hash);
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey } }) ?? null;
      if (row?.status === 'committed' && row.requestHash !== hash) {
        throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
      }
      if (row?.status === 'committed') {
        return (row.response as { ok?: boolean } | null)?.ok ?? true;
      }
    }
    return false;
  }
}

export async function countLines(
  storeId: string,
  lines: { productId: string; countedQty: number }[],
  _holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  if (lines.length === 0 || lines.length > 50) return false;
  const seen = new Set<string>();
  for (const line of lines) {
    if (!Number.isInteger(line.countedQty) || line.countedQty < 0) return false;
    if (seen.has(line.productId)) return false;
    seen.add(line.productId);
  }

  const hash = sha256(JSON.stringify({ storeId, lines }));
  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  // A shelf count is an absolute write, while reservations are concurrent
  // relative writes. Run the read-held + write-AVAILABLE calculation under
  // PostgreSQL SERIALIZABLE isolation so overlapping reservations/counts
  // cannot commit from stale snapshots. Retry serialization conflicts only;
  // other failures still fall through to the durable operation replay check.
  const maxSerializationRetries = 2;
  for (let attempt = 0; attempt <= maxSerializationRetries; attempt += 1) {
    try {
      await prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          for (const { productId, countedQty } of lines) {
            const prev = await tx.stockSlot.findUnique({
              where: {
                storeId_productId_status_holderKey: {
                  storeId,
                  productId,
                  status: 'AVAILABLE',
                  holderKey: SHARED_HOLDER,
                },
              },
              select: { quantity: true },
            });
            const heldRows = (await tx.stockSlot.findMany({
              where: { storeId, productId, status: { in: ['SOFT', 'HARD'] } },
              select: { quantity: true },
            })) ?? [];
            const held = heldRows.reduce((n, r) => n + r.quantity, 0);
            const available = Math.max(0, countedQty - held);
            await tx.stockSlot.upsert({
              where: {
                storeId_productId_status_holderKey: {
                  storeId,
                  productId,
                  status: 'AVAILABLE',
                  holderKey: SHARED_HOLDER,
                },
              },
              create: { storeId, productId, quantity: available, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
              update: { quantity: available },
            });
            await tx.inventoryAdjustment.create({
              data: {
                storeId,
                productId,
                fromQty: prev?.quantity ?? 0,
                toQty: available,
                delta: available - (prev?.quantity ?? 0),
              },
            });
          }
          await recordOperation(tx, operationKey, storeId, 'count', hash);
        },
        { isolationLevel: 'Serializable' },
      );
      return true;
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === 'P2034' && attempt < maxSerializationRetries) {
        continue;
      }

      // A concurrent same-key worker may have committed the operation before
      // this transaction observed its unique constraint/connection outcome.
      if (operationKey) {
        const row =
          (await (prisma as unknown as {
            stockOperation?: {
              findUnique: (a: unknown) => Promise<{
                status: string;
                requestHash: string;
                response: unknown;
              } | null>;
            };
          }).stockOperation?.findUnique?.({ where: { operationKey } })) ?? null;
        if (row?.status === 'committed' && row.requestHash !== hash) {
          throw conflict('Idempotency-Key reused with a different request body', {
            code: 'IDEMPOTENCY_KEY_CONFLICT',
          });
        }
        if (row?.status === 'committed') {
          return (row.response as { ok?: boolean } | null)?.ok ?? true;
        }
      }
      return false;
    }
  }
  return false;
}

export async function consume(productId: string, storeId: string, quantity: number, operationKey?: string): Promise<boolean> {
  return consumeLines(storeId, [{ productId, quantity }], undefined, operationKey);
}

export async function consumeLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  _holderKey?: string,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()] }));

  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const hard = await tx.stockSlot.findFirst({ where: { storeId, productId, status: 'HARD' } });
        if (!hard || hard.quantity < quantity) throw new Error('Insufficient reserved stock');
        const decHard = await tx.stockSlot.updateMany({ where: { id: hard.id, quantity: { gte: quantity } }, data: { quantity: { decrement: quantity } } });
        if (decHard.count !== 1) throw new Error('Insufficient reserved stock');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'CONSUMED', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'CONSUMED', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'consume', hash);
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey } }) ?? null;
      if (row?.status === 'committed' && row.requestHash !== hash) {
        throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
      }
      if (row?.status === 'committed') {
        return (row.response as { ok?: boolean } | null)?.ok ?? true;
      }
    }
    return false;
  }
}

export const SOFT_HOLD_MS = 60_000;

const SHARED_HOLDER = '';

export async function expireSoftReservations(now: Date = new Date()): Promise<number> {
  const expired = await prisma.stockSlot.findMany({
    where: { status: 'SOFT', reservedUntil: { lt: now } },
    select: { id: true, productId: true, storeId: true, quantity: true },
    take: 500,
  });
  if (expired.length === 0) return 0;
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    for (const row of expired) {
      const dec = await tx.stockSlot.updateMany({
        where: { id: row.id, quantity: { gte: row.quantity } },
        data: { quantity: { decrement: row.quantity }, reservedUntil: null },
      });
      if (dec.count !== 1) continue;
      await tx.stockSlot.deleteMany({ where: { id: row.id, quantity: 0 } });
      await tx.stockSlot.upsert({
        where: { storeId_productId_status_holderKey: { storeId: row.storeId, productId: row.productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
        create: { storeId: row.storeId, productId: row.productId, quantity: row.quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
        update: { quantity: { increment: row.quantity } },
      });
    }
  });
  return expired.length;
}

export async function softReserveLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  ttlMs: number = SOFT_HOLD_MS,
  holderKey: string = SHARED_HOLDER,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()], ttlMs, holderKey }));

  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  await expireSoftReservations();
  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const dec = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'AVAILABLE', quantity: { gte: quantity } },
          data: { quantity: { decrement: quantity } },
        });
        if (dec.count !== 1) throw new Error('Insufficient stock');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'SOFT', holderKey } },
          create: { storeId, productId, quantity, status: 'SOFT', holderKey, reservedUntil: new Date(Date.now() + ttlMs) },
          update: { quantity: { increment: quantity }, reservedUntil: new Date(Date.now() + ttlMs) },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'soft-reserve', hash);
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey } }) ?? null;
      if (row?.status === 'committed' && row.requestHash !== hash) {
        throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
      }
      if (row?.status === 'committed') {
        return (row.response as { ok?: boolean } | null)?.ok ?? true;
      }
    }
    return false;
  }
}

export async function promoteLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey: string = SHARED_HOLDER,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()], holderKey }));

  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  await expireSoftReservations();
  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const dec = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'SOFT', holderKey, quantity: { gte: quantity } },
          data: { quantity: { decrement: quantity }, reservedUntil: null },
        });
        if (dec.count !== 1) throw new Error('No soft hold');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'promote', hash);
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey } }) ?? null;
      if (row?.status === 'committed' && row.requestHash !== hash) {
        throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
      }
      if (row?.status === 'committed') {
        return (row.response as { ok?: boolean } | null)?.ok ?? true;
      }
    }
    return false;
  }
}

export async function releaseSoftLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey: string = SHARED_HOLDER,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()], holderKey }));

  const replayed = await replayIfCommitted(operationKey, hash);
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of merged) {
        const dec = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'SOFT', holderKey, quantity: { gte: quantity } },
          data: { quantity: { decrement: quantity }, reservedUntil: null },
        });
        if (dec.count !== 1) throw new Error('No soft hold');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'release-soft', hash);
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const row = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ status: string; requestHash: string; response: unknown } | null> } }).stockOperation?.findUnique?.({ where: { operationKey } }) ?? null;
      if (row?.status === 'committed' && row.requestHash !== hash) {
        throw conflict('Idempotency-Key reused with a different request body', { code: 'IDEMPOTENCY_KEY_CONFLICT' });
      }
      if (row?.status === 'committed') {
        return (row.response as { ok?: boolean } | null)?.ok ?? true;
      }
    }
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

// ---- Reconciliation -------------------------------------------------------

export interface ReconciliationDiscrepancy {
  kind: string;
  detail: string;
}

export interface ReconciliationReport {
  storeId: string;
  checkedAt: string;
  discrepancies: ReconciliationDiscrepancy[];
  stuckOperations: { operationKey: string; kind: string; createdAt: string | null }[];
}

/**
 * Read-only reconciliation: detects negative balances, inconsistent reservation
 * totals, and order hooks (cancel/release/consume/restock) that never recorded
 * a StockOperation. Never mutates stock; unresolved cases surface as
 * discrepancies for an operator.
 */
export async function reconcileStore(storeId: string): Promise<ReconciliationReport> {
  const discrepancies: ReconciliationDiscrepancy[] = [];
  const stuckOperations: ReconciliationReport['stuckOperations'] = [];

  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { cuisine: true } });
  const menuStore = Boolean(store?.cuisine);

  // Inventory slot consistency.
  const slots = await prisma.stockSlot.findMany({ where: { storeId } });
  const byProduct = new Map<string, { available: number; soft: number; hard: number; consumed: number }>();
  for (const s of slots) {
    const acc = byProduct.get(s.productId) ?? { available: 0, soft: 0, hard: 0, consumed: 0 };
    if (s.status === 'AVAILABLE') acc.available += s.quantity;
    else if (s.status === 'SOFT') acc.soft += s.quantity;
    else if (s.status === 'HARD') acc.hard += s.quantity;
    else if (s.status === 'CONSUMED') acc.consumed += s.quantity;
    byProduct.set(s.productId, acc);
  }
  for (const [productId, acc] of byProduct) {
    if (acc.available < 0) discrepancies.push({ kind: 'negative_available', detail: `product ${productId}: available=${acc.available}` });
    if (acc.soft < 0) discrepancies.push({ kind: 'negative_soft', detail: `product ${productId}: soft=${acc.soft}` });
    if (acc.hard < 0) discrepancies.push({ kind: 'negative_hard', detail: `product ${productId}: hard=${acc.hard}` });
    if (acc.consumed < 0) discrepancies.push({ kind: 'negative_consumed', detail: `product ${productId}: consumed=${acc.consumed}` });
  }

  // Order-hook completeness (grocery stores only).
  if (!menuStore) {
    const orders = await prisma.order.findMany({
      where: { storeId, status: { in: ['CANCELLED', 'DELIVERED', 'RETURNED'] } },
      select: { id: true, status: true },
    });
    // Preserve the source order-status event time, rather than stamping every
    // missing journal row with the time this reconciliation report was run.
    // Legacy orders without a matching event are reported with a null time.
    const sourceEvents = orders.length
      ? await prisma.orderEvent.findMany({
          where: {
            orderId: { in: orders.map((order) => order.id) },
            toStatus: { in: ['CANCELLED', 'DELIVERED', 'RETURNED'] },
          },
          select: { orderId: true, toStatus: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const sourceEventAt = new Map<string, Date>();
    for (const event of sourceEvents) {
      const key = `${event.orderId}:${event.toStatus}`;
      // Rows are newest-first, so preserve the latest matching transition.
      if (!sourceEventAt.has(key)) sourceEventAt.set(key, event.createdAt);
    }
    for (const o of orders) {
      let opKey: string | null = null;
      let kind = '';
      // Keys must match the journal keys the order hooks actually write
      // (packages/modules/order/src/service.ts) — no synthetic prefix.
      if (o.status === 'CANCELLED') { opKey = `${o.id}:CANCELLED`; kind = 'release'; }
      else if (o.status === 'DELIVERED') { opKey = `${o.id}:DELIVERED`; kind = 'consume'; }
      else if (o.status === 'RETURNED') { opKey = `${o.id}:RETURNED:restock`; kind = 'restock'; }
      if (!opKey) continue;
      // RETURNED orders may have journaled a release (failed-delivery reverse)
      // OR a restock (completeReturn), or both. Accept either.
      let op: { id: string } | null;
      if (o.status === 'RETURNED') {
        op = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ id: string } | null> } }).stockOperation?.findUnique?.({ where: { operationKey: `${o.id}:RETURNED` }, select: { id: true } }) ?? null;
        if (!op) {
          op = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ id: string } | null> } }).stockOperation?.findUnique?.({ where: { operationKey: `${o.id}:RETURNED:restock` }, select: { id: true } }) ?? null;
          opKey = `${o.id}:RETURNED:restock`;
        } else {
          opKey = `${o.id}:RETURNED`;
        }
      } else {
        op = await (prisma as unknown as { stockOperation?: { findUnique: (a: unknown) => Promise<{ id: string } | null> } }).stockOperation?.findUnique?.({ where: { operationKey: opKey }, select: { id: true } }) ?? null;
      }
      if (!op) {
        stuckOperations.push({ operationKey: opKey, kind, createdAt: sourceEventAt.get(`${o.id}:${o.status}`)?.toISOString() ?? null });
      }
    }
  }

  return {
    storeId,
    checkedAt: new Date().toISOString(),
    discrepancies,
    stuckOperations,
  };
}