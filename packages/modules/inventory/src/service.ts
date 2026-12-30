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

/** The authenticated buyer can use both quantities from this snapshot. */
export async function getBuyerStock(
  storeId: string,
  productIds: string[],
  buyerId: string,
): Promise<Record<string, { available: number; held: number }>> {
  if (!storeId?.trim() || !buyerId?.trim()) return {};
  const ids = [...new Set(productIds.filter(id => typeof id === 'string' && id.trim()))];
  if (ids.length === 0) return {};

  const rows = await prisma.stockSlot.findMany({
    where: {
      storeId,
      productId: { in: ids },
      OR: [
        { status: 'AVAILABLE', holderKey: SHARED_HOLDER },
        { status: 'SOFT', holderKey: buyerId, reservedUntil: { gt: new Date() } },
      ],
    },
    select: { productId: true, status: true, quantity: true },
  });
  const stock = Object.fromEntries(ids.map(id => [id, { available: 0, held: 0 }]));
  for (const row of rows) {
    const level = stock[row.productId]!;
    if (row.status === 'AVAILABLE') level.available = row.quantity;
    if (row.status === 'SOFT') level.held = row.quantity;
  }
  return stock;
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

const MAX_STOCK_QUANTITY = 2_147_483_647; // Prisma StockSlot.quantity: PostgreSQL Int32

function mergeLines(lines: { productId: string; quantity: number }[]): Map<string, number> | null {
  const merged = new Map<string, number>();
  for (const line of lines) {
    if (typeof line.productId !== 'string' || !line.productId.trim() ||
        !Number.isSafeInteger(line.quantity) || line.quantity <= 0 ||
        line.quantity > MAX_STOCK_QUANTITY) return null;
    const combined = (merged.get(line.productId) ?? 0) + line.quantity;
    // A valid individual line can overflow a persisted stock quantity when
    // the same SKU appears twice. Reject before updating any slot or journal.
    if (!Number.isSafeInteger(combined) || combined > MAX_STOCK_QUANTITY) return null;
    merged.set(line.productId, combined);
  }
  return merged.size === 0 ? null : merged;
}

/** All multi-SKU stock writers acquire locks in the same product order.
 * Keep the original Map insertion order for existing StockOperation hashes and
 * persisted response.lines; changing those would break historical key replay.
 */
function stockLinesInLockOrder(lines: ReadonlyMap<string, number>): [string, number][] {
  return [...lines.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}

function stockKeyCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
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
function operationSucceeded(response: Prisma.JsonValue | null): boolean {
  // Committed status alone is not evidence of a successful stock effect.
  // Preserve old { ok: true } rows, but never interpret missing/malformed
  // confirmation as an affirmative stock movement.
  const ok =
    response !== null && typeof response === 'object' && !Array.isArray(response)
      ? response['ok']
      : undefined;
  if (typeof ok !== 'boolean') {
    throw conflict('Stock operation journal has no verifiable outcome', {
      code: 'STOCK_OPERATION_JOURNAL_INVALID',
    });
  }
  return ok;
}

type StockOperationKind =
  | 'reserve' | 'release' | 'restock' | 'count'
  | 'consume' | 'soft-reserve' | 'promote' | 'release-soft';

async function replayCommittedOperation(
  operationKey: string,
  requestHash: string,
  expectedKind: StockOperationKind,
): Promise<boolean | null> {
  const row = await prisma.stockOperation.findUnique({
    where: { operationKey },
    select: { status: true, kind: true, response: true, requestHash: true },
  });
  if (row?.status !== 'committed') return null;
  // The request hash predates the operation kind. Two distinct stock moves
  // can have identical store/lines hashes, so a shared key must NEVER let
  // release/consume replay a reserve (or the reverse) without moving stock.
  if (row.requestHash !== requestHash || row.kind !== expectedKind) {
    throw conflict('Idempotency-Key reused with a different stock operation', {
      code: 'IDEMPOTENCY_KEY_CONFLICT',
    });
  }
  return operationSucceeded(row.response);
}

async function replayIfCommitted(
  operationKey: string | undefined,
  requestHash: string,
  expectedKind: StockOperationKind,
): Promise<boolean | null> {
  if (!operationKey) return null;
  return replayCommittedOperation(operationKey, requestHash, expectedKind);
}

async function recordOperation(
  tx: Prisma.TransactionClient,
  operationKey: string | undefined,
  storeId: string,
  kind: StockOperationKind,
  requestHash: string,
  lines: { productId: string; quantity: number }[],
): Promise<void> {
  if (!operationKey) return;
  await tx.stockOperation.create({
    data: {
      operationKey,
      storeId,
      kind,
      status: 'committed',
      requestHash,
      // Persist the exact merged line effect so read-only reconciliation can
      // verify the hash and quantities without inferring a stock movement.
      response: { ok: true, lines },
    },
  });
}

function checkoutStockKeys(buyerId: string, key: string) {
  const baseKey = 'order:create:reserve:' + sha256(JSON.stringify({ buyerId, key }));
  return [baseKey, baseKey + ':promote', baseKey + ':reserve'] as const;
}

/** A hint for retrying placement only. reserveCheckoutLines verifies the claim and exact effect under lock. */
export async function hasCheckoutReservation(storeId: string, buyerId: string, key: string): Promise<boolean> {
  const journal = await prisma.stockOperation.findFirst({
    where: { storeId, operationKey: { in: [...checkoutStockKeys(buyerId, key)] }, status: 'committed' },
    select: { id: true },
  });
  return journal !== null;
}

/**
 * Keyed order creation owns one HARD reservation across both fulfillment paths.
 * Lock the existing claim row before inspecting journals or changing stock.
 * This serializes same-intent retries with ownership rotation and claim deletion.
 */
export async function reserveCheckoutLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  claim: { buyerId: string; key: string; payloadHash: string; claimId: string },
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const keys = checkoutStockKeys(claim.buyerId, claim.key);
  const [baseKey] = keys;
  const reserveHash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()] }));
  const promoteHash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()], holderKey: claim.buyerId }));
  try {
    return await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // A conditional UPDATE acquires a row lock until commit. No Redis lease
      // or pre-transaction ownership check can provide this guarantee.
      const owned = await tx.orderCreationIdempotency.updateMany({
        where: { id: claim.claimId, buyerId: claim.buyerId, key: claim.key, payloadHash: claim.payloadHash, orderId: null },
        data: { updatedAt: new Date() },
      });
      if (owned.count !== 1) {
        throw conflict('Checkout claim no longer owned', { code: 'ORDER_CREATION_CLAIM_LOST' });
      }
      const journals = await tx.stockOperation.findMany({
        where: { operationKey: { in: [...keys] } },
      });
      if (journals.length > 1) {
        throw conflict('Multiple checkout stock effects require reconciliation', { code: 'STOCK_OPERATION_JOURNAL_INVALID' });
      }
      const existing = journals[0];
      if (existing) {
        const promoted = existing.operationKey === baseKey + ':promote';
        if (existing.storeId !== storeId || existing.status !== 'committed' ||
            existing.kind !== (promoted ? 'promote' : 'reserve') ||
            existing.requestHash !== (promoted ? promoteHash : reserveHash) ||
            !operationSucceeded(existing.response)) {
          throw conflict('Checkout stock journal cannot be replayed', { code: 'STOCK_OPERATION_JOURNAL_INVALID' });
        }
        return true;
      }

      const now = new Date();
      const ordered = stockLinesInLockOrder(merged);
      const soft = await tx.stockSlot.findMany({
        where: { storeId, productId: { in: ordered.map(([id]) => id) }, status: 'SOFT',
          holderKey: claim.buyerId, reservedUntil: { gt: now } },
        select: { productId: true, quantity: true },
      });
      const softByProduct = new Map(soft.map(row => [row.productId, row.quantity]));
      let promote = true;
      for (const [productId, quantity] of ordered) {
        // Match ensureBuyerHold and releaseSoftQuantity by locking SOFT
        // before AVAILABLE. A failed debit rolls the entire basket back.
        const held = Math.min(quantity, softByProduct.get(productId) ?? 0);
        if (held > 0) {
          const dec = await tx.stockSlot.updateMany({
            where: { storeId, productId, status: 'SOFT', holderKey: claim.buyerId,
              reservedUntil: { gt: new Date() }, quantity: { gte: held } },
            data: { quantity: { decrement: held }, version: { increment: 1 } },
          });
          if (dec.count !== 1) throw conflict('Checkout hold changed, retry', { code: 'CHECKOUT_IN_FLIGHT' });
        }
        const needed = quantity - held;
        if (needed > 0) {
          promote = false;
          const dec = await tx.stockSlot.updateMany({
            where: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER, quantity: { gte: needed } },
            data: { quantity: { decrement: needed } },
          });
          if (dec.count !== 1) throw new InsufficientAvailableStock();
        }
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, baseKey + (promote ? ':promote' : ':reserve'), storeId,
        promote ? 'promote' : 'reserve', promote ? promoteHash : reserveHash,
        [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
      return true;
    });
  } catch (error) {
    // Ambiguous transaction failures must remain retryable, not trigger fallback.
    if (error instanceof InsufficientAvailableStock) return false;
    throw error;
  }
}

/**
 * Keyed non-creation order reservation. Both historical journal suffixes
 * represent one logical effect; serialize the decision before reading either.
 * Callers must authenticate the order and derive its operation key server-side.
 * Do not mix this protocol with unfenced writers for the same logical key.
 */
async function reserveOrderLinesInTransaction(
  tx: Prisma.TransactionClient,
  storeId: string,
  merged: ReadonlyMap<string, number>,
  holderKey: string,
  operationKey: string,
  reclaimExpiredReplacement = false,
): Promise<boolean> {
  const reserveHash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()] }));
  const promoteHash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()], holderKey }));
  const promoteKey = operationKey + ':promote';
  const reserveKey = operationKey + ':reserve';
  // Reuse the PostgreSQL transaction-lock pattern; a global key (not storeId)
  // also serializes attempts to reuse the same intent across stores.
  const lockKey = 'faltu:inventory:order-reservation:' + operationKey;
  await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))) t`;
  const journals = await tx.stockOperation.findMany({
    where: { operationKey: { in: [promoteKey, reserveKey, operationKey + ':rollback'] } },
  });
  // A historical rollback can have undone the successful reservation.
  // Never replay or recreate that intent until Order resolves it durably.
  if (journals.some(row => row.operationKey === operationKey + ':rollback')) {
    throw conflict('Order stock reservation requires compensation review', { code: 'STOCK_OPERATION_JOURNAL_INVALID' });
  }
  if (journals.length > 1) {
    throw conflict('Multiple order stock effects require reconciliation', { code: 'STOCK_OPERATION_JOURNAL_INVALID' });
  }
  const existing = journals[0];
  if (existing) {
    const promoted = existing.operationKey === promoteKey;
    if (existing.storeId !== storeId || existing.status !== 'committed' ||
        existing.kind !== (promoted ? 'promote' : 'reserve') ||
        existing.requestHash !== (promoted ? promoteHash : reserveHash) ||
        !operationSucceeded(existing.response)) {
      throw conflict('Order stock journal cannot be replayed', { code: 'STOCK_OPERATION_JOURNAL_INVALID' });
    }
    return true;
  }
  const ordered = stockLinesInLockOrder(merged);
  const soft = await tx.stockSlot.findMany({
    where: { storeId, productId: { in: ordered.map(([id]) => id) }, status: 'SOFT',
      holderKey, reservedUntil: { gt: new Date() } },
    select: { productId: true, quantity: true },
  });
  const softByProduct = new Map(soft.map(row => [row.productId, row.quantity]));
  const promote = ordered.every(([id, quantity]) => (softByProduct.get(id) ?? 0) >= quantity);
  for (const [productId, quantity] of ordered) {
    if (!promote && reclaimExpiredReplacement) {
      const available = await tx.stockSlot.findFirst({
        where: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
        select: { quantity: true },
      });
      if ((available?.quantity ?? 0) < quantity) {
        // Only the replacement SKU is eligible for this bounded reclaim.
        // Expiry CAS and both stock legs share the caller's transaction.
        const now = new Date();
        const expired = await tx.stockSlot.findMany({
          where: { storeId, productId, status: 'SOFT', reservedUntil: { lt: now }, quantity: { gt: 0 } },
          select: { id: true, productId: true, storeId: true, quantity: true, reservedUntil: true },
          orderBy: { id: 'asc' },
          take: 500,
        });
        await releaseExpiredSoftRows(tx, expired, now);
      }
    }
    const dec = await tx.stockSlot.updateMany({
      where: promote
        ? { storeId, productId, status: 'SOFT', holderKey,
            reservedUntil: { gt: new Date() }, quantity: { gte: quantity } }
        : { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER, quantity: { gte: quantity } },
      data: { quantity: { decrement: quantity } },
    });
    if (dec.count !== 1) {
      if (promote) throw conflict('Order stock hold changed; retry', { code: 'CHECKOUT_IN_FLIGHT' });
      throw new InsufficientAvailableStock();
    }
    await tx.stockSlot.upsert({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
      create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
      update: { quantity: { increment: quantity } },
    });
  }
  await recordOperation(tx, promote ? promoteKey : reserveKey, storeId,
    promote ? 'promote' : 'reserve', promote ? promoteHash : reserveHash,
    [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
  return true;
}

export async function reserveOrderLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey: string,
  operationKey: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  if (!operationKey || !holderKey) throw conflict('Order stock reservation requires an intent and holder');
  const attempt = async (): Promise<boolean> => {
    try {
      return await prisma.$transaction(
        tx => reserveOrderLinesInTransaction(tx, storeId, merged, holderKey, operationKey),
        { isolationLevel: 'ReadCommitted' },
      );
    } catch (error) {
      if (error instanceof InsufficientAvailableStock) return false;
      // Unknown commit outcomes remain retryable with the same logical key.
      throw error;
    }
  };

  if (await attempt()) return true;
  // A confirmed shortage can be caused by expired holds not yet swept.
  // Reclaim only requested SKUs, outside the reservation transaction, then
  // retry once under the same durable intent fence. Never sweep on replay
  // or turn an ambiguous transaction failure into a fresh reservation.
  await expireSoftReservations(new Date(), { storeId, productIds: [...merged.keys()] });
  // Another worker may already have reclaimed the hold or committed this
  // same intent. Zero rows reclaimed by us is not proof of either shortage.
  return attempt();
}

export async function reserve(productId: string, storeId: string, quantity: number, operationKey?: string): Promise<boolean> {
  return reserveLines(storeId, [{ productId, quantity }], undefined, operationKey);
}

/**
 * The conditional UPDATE returning zero rows is a confirmed shortage; a
 * database failure or lost COMMIT acknowledgement is not.
 */
class InsufficientAvailableStock extends Error {
  constructor() {
    super('Insufficient available stock');
    this.name = 'InsufficientAvailableStock';
  }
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

  const replayed = await replayIfCommitted(operationKey, hash, 'reserve');
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
        const dec = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'AVAILABLE', quantity: { gte: quantity } },
          data: { quantity: { decrement: quantity } },
        });
        if (dec.count !== 1) throw new InsufficientAvailableStock();
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'reserve', hash, [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
    });
    return true;
  } catch (error) {
    // A transaction may COMMIT even when its acknowledgement is lost.
    // Check the durable journal first to recognize a successful replay
    // without applying the inventory movement twice.
    if (operationKey) {
      const replayed = await replayCommittedOperation(operationKey, hash, 'reserve');
      if (replayed !== null) return replayed;
    }
    // Only the conditional stock decrement's zero-row result is a
    // deterministic shortage. All other failures remain retryable and
    // must never terminalize a potentially committed add-items reserve.
    if (error instanceof InsufficientAvailableStock) return false;
    throw error;
  }
}

export async function release(productId: string, storeId: string, quantity: number, operationKey?: string): Promise<boolean> {
  return releaseLines(storeId, [{ productId, quantity }], undefined, operationKey);
}

async function releaseStockInTransaction(
  tx: Prisma.TransactionClient,
  storeId: string,
  merged: ReadonlyMap<string, number>,
  hash: string,
  operationKey?: string,
): Promise<void> {
  for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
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
  await recordOperation(tx, operationKey, storeId, 'release', hash, [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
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

  const replayed = await replayIfCommitted(operationKey, hash, 'release');
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(tx => releaseStockInTransaction(tx, storeId, merged, hash, operationKey));
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const replayed = await replayCommittedOperation(operationKey, hash, 'release');
      if (replayed !== null) return replayed;
    }
    return false;
  }
}

/**
 * Stage a fresh substitution's two stock effects in the caller's transaction.
 * Order must lock and validate its own row first, then commit the item update
 * in the same transaction. Never catch an error and commit a partial swap.
 * Existing journals require explicit Order reconciliation, not a new swap.
 * Keep historical reserve/promote/release keys for committed-effect replay.
 */
export async function swapOrderStockInTransaction(
  tx: Prisma.TransactionClient,
  storeId: string,
  fromProductId: string,
  toProductId: string,
  quantity: number,
  holderKey: string,
  operationKey: string,
): Promise<void> {
  const original = mergeLines([{ productId: fromProductId, quantity }]);
  const replacement = mergeLines([{ productId: toProductId, quantity }]);
  if (!original || !replacement || fromProductId === toProductId || !holderKey || !operationKey) {
    throw conflict('Invalid substitution stock intent', { code: 'STOCK_SUBSTITUTION_INTENT_INVALID' });
  }
  const lockKey = 'faltu:inventory:order-reservation:' + operationKey;
  await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))) t`;
  const prior = await tx.stockOperation.findMany({
    where: { operationKey: { in: [operationKey, operationKey + ':reserve', operationKey + ':promote',
      operationKey + ':release', operationKey + ':rollback'] } },
    select: { operationKey: true },
  });
  if (prior.length !== 0) {
    throw conflict('Existing substitution stock intent requires order reconciliation', {
      code: 'STOCK_OPERATION_JOURNAL_INVALID',
    });
  }
  const releaseOriginal = () => releaseStockInTransaction(tx, storeId, original,
    sha256(JSON.stringify({ storeId, lines: [...original.entries()] })), operationKey + ':release');
  const reserveReplacement = async () => {
    try {
      await reserveOrderLinesInTransaction(tx, storeId, replacement, holderKey, operationKey, true);
    } catch (error) {
      if (error instanceof InsufficientAvailableStock) {
        throw conflict('Substitute out of stock', { code: 'SUBSTITUTE_OUT_OF_STOCK' });
      }
      throw error;
    }
  };
  // Acquire product locks in consistent SKU order, regardless of swap direction.
  // Both stock moves and journals are rolled back if either fails.
  if (stockKeyCompare(fromProductId, toProductId) < 0) {
    await releaseOriginal();
    await reserveReplacement();
  } else {
    await reserveReplacement();
    await releaseOriginal();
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

  const replayed = await replayIfCommitted(operationKey, hash, 'restock');
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'restock', hash, [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const replayed = await replayCommittedOperation(operationKey, hash, 'restock');
      if (replayed !== null) return replayed;
    }
    return false;
  }
}

export interface InventoryCountActor {
  actorId: string;
  actorRole: string;
  reason?: string | null;
}

export async function countLines(
  storeId: string,
  lines: { productId: string; countedQty: number }[],
  actor: InventoryCountActor,
  operationKey?: string,
): Promise<boolean> {
  if (!actor.actorId || !actor.actorRole) return false;
  const reason = actor.reason?.trim() || null;
  if (reason && reason.length > 200) return false;
  if (lines.length === 0 || lines.length > 50) return false;
  const seen = new Set<string>();
  for (const line of lines) {
    if (!Number.isInteger(line.countedQty) || line.countedQty < 0) return false;
    if (seen.has(line.productId)) return false;
    seen.add(line.productId);
  }

  const hash = sha256(JSON.stringify({ storeId, lines }));
  const replayed = await replayIfCommitted(operationKey, hash, 'count');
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
          for (const { productId, countedQty } of [...lines].sort((a, b) => stockKeyCompare(a.productId, b.productId))) {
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
                actorId: actor.actorId,
                actorRole: actor.actorRole,
                reason,
              },
            });
          }
          await recordOperation(tx, operationKey, storeId, 'count', hash, lines.map(({ productId, countedQty }) => ({ productId, quantity: countedQty })));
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
        const replayed = await replayCommittedOperation(operationKey, hash, 'count');
        if (replayed !== null) return replayed;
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

  const replayed = await replayIfCommitted(operationKey, hash, 'consume');
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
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
      await recordOperation(tx, operationKey, storeId, 'consume', hash, [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const replayed = await replayCommittedOperation(operationKey, hash, 'consume');
      if (replayed !== null) return replayed;
    }
    return false;
  }
}

export const SOFT_HOLD_MS = 60_000;

const SHARED_HOLDER = '';

async function releaseExpiredSoftRows(
  tx: Prisma.TransactionClient,
  expired: readonly { id: string; productId: string; storeId: string; quantity: number; reservedUntil: Date | null }[],
  now: Date,
): Promise<number> {
  let released = 0;
  for (const row of [...expired].sort((a, b) =>
    stockKeyCompare(a.storeId, b.storeId) ||
    stockKeyCompare(a.productId, b.productId) ||
    stockKeyCompare(a.id, b.id)
  )) {
    const dec = await tx.stockSlot.updateMany({
      // Recheck the scanned generation and exact quantity. A renewed or
      // partially promoted hold must not be returned to AVAILABLE.
      where: { id: row.id, status: 'SOFT', reservedUntil: { equals: row.reservedUntil, lt: now }, quantity: row.quantity },
      data: { quantity: { decrement: row.quantity }, reservedUntil: null },
    });
    if (dec.count !== 1) continue;
    released++;
    await tx.stockSlot.deleteMany({ where: { id: row.id, quantity: 0 } });
    await tx.stockSlot.upsert({
      where: { storeId_productId_status_holderKey: { storeId: row.storeId, productId: row.productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER } },
      create: { storeId: row.storeId, productId: row.productId, quantity: row.quantity, status: 'AVAILABLE', holderKey: SHARED_HOLDER },
      update: { quantity: { increment: row.quantity } },
    });
  }
  return released;
}

export async function expireSoftReservations(
  now: Date = new Date(),
  scope?: { storeId: string; productIds: string[] },
): Promise<number> {
  const expired = await prisma.stockSlot.findMany({
    where: { status: 'SOFT', reservedUntil: { lt: now },
      ...(scope ? { storeId: scope.storeId, productId: { in: scope.productIds } } : {}) },
    select: { id: true, productId: true, storeId: true, quantity: true, reservedUntil: true },
    take: 500,
  });
  if (expired.length === 0) return 0;
  return prisma.$transaction(tx => releaseExpiredSoftRows(tx, expired, now));
}

/**
 * Top up one cart line to an absolute target. Two writers can observe the same
 * Redis snapshot, so an additive reservation here would hold the units twice.
 */
export async function ensureBuyerHold(
  storeId: string,
  productId: string,
  buyerId: string,
  target: number,
): Promise<boolean> {
  if (!storeId?.trim() || !productId?.trim() || !buyerId?.trim() ||
      !Number.isSafeInteger(target) || target <= 0 || target > MAX_STOCK_QUANTITY) return false;

  const slot = { storeId, productId, status: 'SOFT' as const, holderKey: buyerId };
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        // Advance the reservation version under the row lock even on reuse.
        // An older cart release must not return units this request just claimed.
        const held = await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: slot },
          create: { ...slot, quantity: 0 },
          update: { version: { increment: 1 } },
          select: { quantity: true, reservedUntil: true },
        });
        // Leave stale stock to the expiry worker. Never renew expired units.
        if (held.quantity < 0 || (held.quantity > 0 && (!held.reservedUntil ||
            held.reservedUntil.getTime() <= Date.now()))) throw new NoLiveSoftHold();
        const delta = target - held.quantity;
        if (delta <= 0) return true;

        const debit = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'AVAILABLE', holderKey: SHARED_HOLDER, quantity: { gte: delta } },
          data: { quantity: { decrement: delta } },
        });
        if (debit.count !== 1) throw new InsufficientAvailableStock();
        const now = new Date();
        const credit = await tx.stockSlot.updateMany({
          where: { ...slot, quantity: held.quantity, ...(held.quantity > 0 ? { reservedUntil: { gt: now } } : {}) },
          data: { quantity: target, reservedUntil: new Date(now.getTime() + SOFT_HOLD_MS) },
        });
        if (credit.count !== 1) throw new NoLiveSoftHold();
        return true;
      }, { isolationLevel: 'ReadCommitted' });
    } catch (error) {
      if (error instanceof InsufficientAvailableStock || error instanceof NoLiveSoftHold) return false;
      // A concurrent first insert can win when Prisma emulates UPSERT.
      if (attempt === 0 && (error as { code?: string })?.code === 'P2002') continue;
      throw error;
    }
  }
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

  const replayed = await replayIfCommitted(operationKey, hash, 'soft-reserve');
  if (replayed !== null) return replayed;

  await expireSoftReservations();
  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
        const dec = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'AVAILABLE', quantity: { gte: quantity } },
          data: { quantity: { decrement: quantity } },
        });
        if (dec.count !== 1) throw new Error('Insufficient stock');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'SOFT', holderKey } },
          create: { storeId, productId, quantity, status: 'SOFT', holderKey, reservedUntil: new Date(Date.now() + ttlMs) },
          update: { quantity: { increment: quantity }, reservedUntil: new Date(Date.now() + ttlMs), version: { increment: 1 } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'soft-reserve', hash, [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const replayed = await replayCommittedOperation(operationKey, hash, 'soft-reserve');
      if (replayed !== null) return replayed;
    }
    return false;
  }
}

class NoLiveSoftHold extends Error {}

export async function promoteLines(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  holderKey: string = SHARED_HOLDER,
  operationKey?: string,
): Promise<boolean> {
  const merged = mergeLines(lines);
  if (!merged) return false;
  const hash = sha256(JSON.stringify({ storeId, lines: [...merged.entries()], holderKey }));

  const replayed = await replayIfCommitted(operationKey, hash, 'promote');
  if (replayed !== null) return replayed;

  await expireSoftReservations();
  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
        const dec = await tx.stockSlot.updateMany({
          where: { storeId, productId, status: 'SOFT', holderKey, quantity: { gte: quantity }, reservedUntil: { gt: new Date() } },
          data: { quantity: { decrement: quantity } },
        });
        if (dec.count !== 1) throw new NoLiveSoftHold('No soft hold');
        await tx.stockSlot.upsert({
          where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: SHARED_HOLDER } },
          create: { storeId, productId, quantity, status: 'HARD', holderKey: SHARED_HOLDER },
          update: { quantity: { increment: quantity } },
        });
      }
      await recordOperation(tx, operationKey, storeId, 'promote', hash, [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
    });
    return true;
  } catch (error) {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const replayed = await replayCommittedOperation(operationKey, hash, 'promote');
      if (replayed !== null) return replayed;
    }
    if (error instanceof NoLiveSoftHold) return false;
    throw error;
  }
}

async function releaseSoftQuantity(
  tx: Prisma.TransactionClient,
  storeId: string,
  productId: string,
  holderKey: string,
  quantity: number,
  expected?: { id: string; version: number },
): Promise<boolean> {
  const dec = await tx.stockSlot.updateMany({
    where: {
      storeId, productId, status: 'SOFT', holderKey, quantity: { gte: quantity },
      ...(expected && { id: expected.id, version: expected.version, reservedUntil: { gt: new Date() } }),
    },
    data: { quantity: { decrement: quantity } },
  });
  if (dec.count !== 1) return false;
  const available = { storeId, productId, status: 'AVAILABLE' as const, holderKey: SHARED_HOLDER };
  await tx.stockSlot.upsert({
    where: { storeId_productId_status_holderKey: available },
    create: { ...available, quantity },
    update: { quantity: { increment: quantity } },
  });
  return true;
}

/** Capture before the cart CAS. Invoke only after that write succeeds. */
export async function prepareBuyerHoldRelease(
  storeId: string,
  lines: { productId: string; quantity: number }[],
  buyerId: string,
): Promise<() => Promise<boolean>> {
  const merged = mergeLines(lines);
  if (!merged || !storeId?.trim() || !buyerId?.trim()) return async () => false;
  const rows = await prisma.stockSlot.findMany({
    where: {
      storeId, holderKey: buyerId, status: 'SOFT', productId: { in: [...merged.keys()] },
      quantity: { gt: 0 }, reservedUntil: { gt: new Date() },
    },
    select: { productId: true, id: true, version: true, quantity: true },
  });
  if (!rows.length) return async () => false;
  const slots = new Map(rows.map(row => [row.productId, row]));
  // Two distinct decreases may share one reservation version. Run each
  // successful mutation's callback once, even when its result is uncertain.
  let result: Promise<boolean> | undefined;
  return () => result ??= prisma.$transaction(async tx => {
    let complete = true;
    for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
      const slot = slots.get(productId);
      if (!slot || !await releaseSoftQuantity(tx, storeId, productId, buyerId, Math.min(quantity, slot.quantity), slot)) complete = false;
    }
    return complete;
  });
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

  const replayed = await replayIfCommitted(operationKey, hash, 'release-soft');
  if (replayed !== null) return replayed;

  try {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const [productId, quantity] of stockLinesInLockOrder(merged)) {
        if (!await releaseSoftQuantity(tx, storeId, productId, holderKey, quantity)) throw new Error('No soft hold');
      }
      await recordOperation(tx, operationKey, storeId, 'release-soft', hash, [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })));
    });
    return true;
  } catch {
    // Any failure inside the transaction (domain error or unique violation)
    // may be the result of a concurrent commit that landed first. Re-check
    // the durable journal before reporting failure: a committed row with a
    // matching hash is a successful replay, not a failure.
    if (operationKey) {
      const replayed = await replayCommittedOperation(operationKey, hash, 'release-soft');
      if (replayed !== null) return replayed;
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
interface ReconciliationLine { productId: string; quantity: number }

function mergeReconciliationLines(lines: ReconciliationLine[]): Map<string, number> {
  const merged = new Map<string, number>();
  for (const line of lines) {
    merged.set(line.productId, (merged.get(line.productId) ?? 0) + line.quantity);
  }
  return merged;
}

function sameReconciliationLines(left: Map<string, number>, right: Map<string, number>): boolean {
  if (left.size !== right.size) return false;
  for (const [productId, quantity] of left) {
    if (right.get(productId) !== quantity) return false;
  }
  return true;
}

function readEffectSnapshot(response: unknown): Map<string, number> | null {
  if (!response || typeof response !== 'object') return null;
  const value = response as { ok?: unknown; lines?: unknown };
  if (value.ok !== true || !Array.isArray(value.lines) || value.lines.length === 0) return null;

  const merged = new Map<string, number>();
  for (const line of value.lines) {
    if (!line || typeof line !== 'object') return null;
    const entry = line as { productId?: unknown; quantity?: unknown };
    if (
      typeof entry.productId !== 'string' ||
      entry.productId.length === 0 ||
      !Number.isSafeInteger(entry.quantity) ||
      (entry.quantity as number) <= 0 ||
      merged.has(entry.productId)
    ) {
      return null;
    }
    merged.set(entry.productId, entry.quantity as number);
  }
  return merged;
}

function inspectTerminalStockOperation(
  storeId: string,
  operationKey: string,
  expectedKind: string,
  expectedLines: Map<string, number>,
  operation: { storeId: string; kind: string; status: string; requestHash: string; response: unknown },
  discrepancies: ReconciliationDiscrepancy[],
  expectedRequestHash?: string,
): void {
  if (operation.storeId !== storeId) {
    discrepancies.push({
      kind: 'stock_operation_store_mismatch',
      detail: operationKey + ': expected storeId=' + storeId + ', found storeId=' + operation.storeId,
    });
  }
  if (operation.kind !== expectedKind) {
    discrepancies.push({
      kind: 'stock_operation_kind_mismatch',
      detail: operationKey + ': expected kind=' + expectedKind + ', found kind=' + operation.kind,
    });
  }
  if (operation.status !== 'committed') {
    discrepancies.push({
      kind: 'stock_operation_status_mismatch',
      detail: operationKey + ': expected status=committed, found status=' + operation.status,
    });
  }

  const snapshot = readEffectSnapshot(operation.response);
  if (!snapshot) {
    discrepancies.push({
      kind: 'stock_operation_effect_snapshot_missing',
      detail: operationKey + ': journal row has no valid persisted effect lines; inspect the original operation manually',
    });
    return;
  }

  const hashFromSnapshot = sha256(
    JSON.stringify({ storeId, lines: [...snapshot.entries()] }),
  );
  // Promotion operations bind the buyer's SOFT-hold holderKey into their
  // request hash. Callers pass that source-backed hash when validating one;
  // all other operations derive the hash from the persisted effect snapshot.
  if (operation.requestHash !== (expectedRequestHash ?? hashFromSnapshot)) {
    discrepancies.push({
      kind: 'stock_operation_hash_mismatch',
      detail: operationKey + ': requestHash does not match its persisted effect snapshot',
    });
  }
  if (!sameReconciliationLines(snapshot, expectedLines)) {
    discrepancies.push({
      kind: 'stock_operation_quantity_mismatch',
      detail: operationKey + ': persisted effect lines do not match the current order/return line quantities',
    });
  }
}

/**
 * An order:create:reserve journal is committed before the commercial Order
 * INSERT. A crash between those commits can leave HARD stock held while the
 * buyer's durable claim still has orderId=null. The operation key hashes the
 * exact (buyerId,key) pair; it must never be guessed from a product or cart.
 *
 * Scan only mature, unlinked claims. A journal plus a pending claim is
 * `potential` orphan evidence, not proof that it is safe to release stock:
 * a retry, competing transaction or delayed commit may still be in progress.
 * No stock mutation, claim deletion, or automatic compensation is performed.
 */
const STALE_CREATE_CLAIM_MIN_AGE_MS = 15 * 60_000;
// One store reconciliation must be bounded, including the unavoidable legacy
// global pending-claim correlation (claims have no storeId foreign key).
const MAX_CREATE_RESERVATION_AUDIT_ROWS = 500;

async function inspectStaleCreateReservations(
  storeId: string,
  checkedAt: Date,
  discrepancies: ReconciliationDiscrepancy[],
  stuckOperations: ReconciliationReport['stuckOperations'],
): Promise<void> {
  const cutoff = new Date(checkedAt.getTime() - STALE_CREATE_CLAIM_MIN_AGE_MS);

  // Start with THIS store's durable effects. Most stores have no mature
  // keyed-create journals; avoid scanning every buyer's pending claims for
  // those stores. A recently committed reserve must NOT be called stale
  // merely because a claim was first created long ago and just retried.
  const journalRows = await prisma.stockOperation.findMany({
    where: {
      storeId,
      operationKey: { startsWith: 'order:create:reserve:' },
      createdAt: { lt: cutoff },
    },
    select: {
      operationKey: true,
      kind: true,
      status: true,
      requestHash: true,
      response: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MAX_CREATE_RESERVATION_AUDIT_ROWS + 1,
  });
  if (journalRows.length === 0) return;
  if (journalRows.length > MAX_CREATE_RESERVATION_AUDIT_ROWS) {
    discrepancies.push({
      kind: 'unlinked_create_reservation_scan_capped',
      detail: 'Store ' + storeId + ': only the newest ' +
        MAX_CREATE_RESERVATION_AUDIT_ROWS +
        ' mature keyed-create journals were inspected; older store effects need a paged audit',
    });
  }
  const journals = journalRows.slice(0, MAX_CREATE_RESERVATION_AUDIT_ROWS);
  const journalByKey = new Map(journals.map((journal) => [journal.operationKey, journal]));

  // Legacy OrderCreationIdempotency has no storeId. The only sound read-only
  // correlation is the deterministic buyer/key -> operationKey hash. The
  // bounded global query may omit a relevant claim; disclose incomplete
  // correlation rather than reporting a falsely clean store.
  const pendingRows = await prisma.orderCreationIdempotency.findMany({
    where: { orderId: null, createdAt: { lt: cutoff } },
    select: { buyerId: true, key: true, createdAt: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MAX_CREATE_RESERVATION_AUDIT_ROWS + 1,
  });
  if (pendingRows.length > MAX_CREATE_RESERVATION_AUDIT_ROWS) {
    discrepancies.push({
      kind: 'unlinked_create_reservation_scan_capped',
      detail: 'Store ' + storeId +
        ': pending-claim correlation reached its safe page limit. This store report is incomplete; ' +
        'continue with a paged, admin-controlled audit before declaring reservations reconciled',
    });
  }

  for (const claim of pendingRows.slice(0, MAX_CREATE_RESERVATION_AUDIT_ROWS)) {
    const baseKey = 'order:create:reserve:' + sha256(JSON.stringify({
      buyerId: claim.buyerId,
      key: claim.key,
    }));
    // The legacy reserve hook writes the base key; the monolith fulfilment
    // adapter writes distinct promotion and fallback reservation keys.
    const candidates = [
      { operationKey: baseKey, kind: 'reserve' },
      { operationKey: baseKey + ':promote', kind: 'promote' },
      { operationKey: baseKey + ':reserve', kind: 'reserve' },
    ];
    let verifiedEffects = 0;
    for (const { operationKey, kind } of candidates) {
      const operation = journalByKey.get(operationKey);
      if (!operation) continue;

      if (operation.kind !== kind || operation.status !== 'committed') {
        discrepancies.push({
          kind: 'unlinked_create_reservation_journal_invalid',
          detail: operationKey + ': aged unlinked claim has journal kind=' +
            operation.kind + ', status=' + operation.status +
            '; operator must verify actual stock effect',
        });
        continue;
      }
      const lines = readEffectSnapshot(operation.response);
      if (!lines || operation.requestHash !== sha256(JSON.stringify({
        storeId,
        lines: [...lines.entries()],
        ...(kind === 'promote' ? { holderKey: claim.buyerId } : {}),
      }))) {
        discrepancies.push({
          kind: 'unlinked_create_reservation_effect_unverifiable',
          detail: operationKey +
            ': committed reservation journal effect snapshot or hash is unverifiable; inspect ledger and physical stock',
        });
        continue;
      }
      verifiedEffects++;
      stuckOperations.push({
        operationKey,
        kind: 'potential_unlinked_create_reservation',
        createdAt: claim.createdAt.toISOString(),
      });
      discrepancies.push({
        kind: 'potential_unlinked_create_reservation',
        detail: operationKey + ': aged pending claim and mature committed HARD reservation journal; ' +
          'this is a read-only snapshot, not proof the claim is still unlinked or the stock can be released. ' +
          'Review the Order, claim, journal and physical stock before manual intervention',
      });
    }
    if (verifiedEffects > 1) {
      discrepancies.push({
        kind: 'multiple_unlinked_create_reservation_effects',
        detail: baseKey + ': multiple mature committed reservation effects match one checkout intent; ' +
          'inspect all journal rows before any manual intervention',
      });
    }
  }
}

/**
 * Reverse correlation: a reservation can commit before any substituted
 * OrderItem exists. Mature store-local journals are only review evidence,
 * never authorization to release stock (an order retry may still be active).
 */
const MAX_SUBSTITUTION_RESERVATION_AUDIT_ROWS = 500;
async function inspectUnlinkedSubstitutionReservations(
  storeId: string,
  checkedAt: Date,
  discrepancies: ReconciliationDiscrepancy[],
  stuckOperations: ReconciliationReport['stuckOperations'],
): Promise<void> {
  const cutoff = new Date(checkedAt.getTime() - 15 * 60_000);
  const rows = await prisma.stockOperation.findMany({
    where: {
      storeId, createdAt: { lt: cutoff },
      AND: [
        { operationKey: { contains: ':SUBSTITUTE:' } },
        { OR: [{ operationKey: { endsWith: ':reserve' } }, { operationKey: { endsWith: ':promote' } }] },
      ],
    },
    select: { operationKey: true, kind: true, status: true, requestHash: true, response: true, createdAt: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MAX_SUBSTITUTION_RESERVATION_AUDIT_ROWS + 1,
  });
  if (rows.length > MAX_SUBSTITUTION_RESERVATION_AUDIT_ROWS) {
    discrepancies.push({
      kind: 'unlinked_substitution_reservation_scan_capped',
      detail: 'Store ' + storeId + ': only the newest 500 mature substitution reservation journals were inspected; older effects need a paged audit',
    });
  }
  const candidates = rows.slice(0, MAX_SUBSTITUTION_RESERVATION_AUDIT_ROWS).flatMap((row) => {
    const parts = row.operationKey.split(':');
    const [orderId, marker, fromProductId, kind] = parts;
    if (parts.length !== 4 || !orderId || marker !== 'SUBSTITUTE' || !fromProductId ||
        (kind !== 'reserve' && kind !== 'promote')) {
      discrepancies.push({
        kind: 'unlinked_substitution_journal_invalid',
        detail: row.operationKey + ': unrecognized substitution journal identity; inspect manually',
      });
      return [];
    }
    return [{ row, orderId, fromProductId, kind, base: orderId + ':SUBSTITUTE:' + fromProductId }];
  });
  if (candidates.length === 0) return;

  // Include every order status, but never read another store's order.
  const orders = await prisma.order.findMany({
    where: { storeId, id: { in: [...new Set(candidates.map((candidate) => candidate.orderId))] } },
    select: { id: true, buyerId: true, items: { select: { substituteOfProductId: true } } },
  });
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const relatedKeys = [...new Set(candidates.flatMap(({ base }) =>
    [base + ':reserve', base + ':promote', base + ':release', base + ':rollback']))];
  // A newer journal may already exist; do not filter the related rows by age.
  const related = await prisma.stockOperation.findMany({
    where: { storeId, operationKey: { in: relatedKeys } },
    select: { operationKey: true },
  });
  const existingKeys = new Set(related.map((row) => row.operationKey));

  for (const { row, orderId, fromProductId, kind, base } of candidates) {
    const order = orderById.get(orderId);
    if (!order) {
      discrepancies.push({
        kind: 'unlinked_substitution_order_unverifiable',
        detail: row.operationKey + ': no matching order in this store; verify journal ownership manually',
      });
      continue;
    }
    // Forward reconciliation already inspects committed substitution lines.
    if (order.items.some((item) => item.substituteOfProductId === fromProductId)) continue;
    const lines = readEffectSnapshot(row.response);
    if (row.kind !== kind || row.status !== 'committed' || !lines || lines.size !== 1 ||
        lines.has(fromProductId) || row.requestHash !== sha256(JSON.stringify({
          storeId, lines: [...lines.entries()],
          ...(kind === 'promote' ? { holderKey: order.buyerId } : {}),
        }))) {
      discrepancies.push({
        kind: 'unlinked_substitution_journal_invalid',
        detail: row.operationKey + ': reservation kind, status, effect or hash is unverifiable; inspect manually',
      });
      continue;
    }
    if (existingKeys.has(base + ':release') || existingKeys.has(base + ':rollback') ||
        (existingKeys.has(base + ':reserve') && existingKeys.has(base + ':promote'))) {
      discrepancies.push({
        kind: 'unlinked_substitution_conflicting_journals',
        detail: row.operationKey + ': another reservation, release or rollback journal exists without a persisted substitution; inspect all effects manually',
      });
      continue;
    }
    stuckOperations.push({
      operationKey: row.operationKey,
      kind: 'potential_unlinked_substitution_reservation',
      createdAt: row.createdAt.toISOString(),
    });
    discrepancies.push({
      kind: 'potential_unlinked_substitution_reservation',
      detail: row.operationKey + ': mature replacement reservation without a matching persisted substitution in this snapshot; verify order, journals and physical stock before intervention',
    });
  }
}

/**
 * Read-only reconciliation:
 * - detects negative stock buckets and expired/missing-TTL SOFT holds;
 * - compares open grocery-order demand with aggregate HARD stock and reports
 *   only provable aggregate shortfalls (not unexplained excess reservations);
 * - detects missing terminal order stock journals;
 * - validates substitution reserve/promote and original-release journals;
 * - validates journal kind/status, requestHash and persisted effect quantities.
 *
 * SOFT holds have no durable cart-line relation, and HARD holds may also be
 * created by the standalone reserve API. Therefore the report does not infer
 * exact cart demand or classify unexplained HARD excess as a defect. Legacy
 * journal rows without effect snapshots remain unverifiable; nothing is
 * automatically repaired.
 */
export async function reconcileStore(storeId: string): Promise<ReconciliationReport> {
  const discrepancies: ReconciliationDiscrepancy[] = [];
  const stuckOperations: ReconciliationReport['stuckOperations'] = [];

  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { cuisine: true } });
  const menuStore = Boolean(store?.cuisine);

  const reconciliationNow = new Date();
  // StockSlot is shared across carts and orders. Inspect the buckets without
  // treating SOFT as order demand: SOFT rows do not carry a durable cart-line
  // relation, while HARD rows may also be created by the standalone reserve API.
  const slots = await prisma.stockSlot.findMany({ where: { storeId } });
  const byProduct = new Map<string, { available: number; soft: number; hard: number; consumed: number }>();
  for (const slot of slots) {
    const acc = byProduct.get(slot.productId) ?? { available: 0, soft: 0, hard: 0, consumed: 0 };
    if (slot.status === 'AVAILABLE') acc.available += slot.quantity;
    else if (slot.status === 'SOFT') {
      acc.soft += slot.quantity;
      if (slot.quantity > 0 && (!slot.reservedUntil || slot.reservedUntil <= reconciliationNow)) {
        discrepancies.push({
          kind: slot.reservedUntil ? 'soft_reservation_expired' : 'soft_reservation_expiry_missing',
          detail: 'product ' + slot.productId + ': holder=' + (slot.holderKey || 'unknown') +
            ', quantity=' + slot.quantity +
            (slot.reservedUntil ? ', reservedUntil=' + slot.reservedUntil.toISOString() : ', reservedUntil is null'),
        });
      }
    } else if (slot.status === 'HARD') acc.hard += slot.quantity;
    else if (slot.status === 'CONSUMED') acc.consumed += slot.quantity;
    byProduct.set(slot.productId, acc);
  }
  for (const [productId, acc] of byProduct) {
    if (acc.available < 0) discrepancies.push({ kind: 'negative_available', detail: 'product ' + productId + ': available=' + acc.available });
    if (acc.soft < 0) discrepancies.push({ kind: 'negative_soft', detail: 'product ' + productId + ': soft=' + acc.soft });
    if (acc.hard < 0) discrepancies.push({ kind: 'negative_hard', detail: 'product ' + productId + ': hard=' + acc.hard });
    if (acc.consumed < 0) discrepancies.push({ kind: 'negative_consumed', detail: 'product ' + productId + ': consumed=' + acc.consumed });
  }

  // Order-hook completeness and open-order reservation coverage (grocery stores only).
  if (!menuStore) {
    const openOrders = await prisma.order.findMany({
      where: {
        storeId,
        status: { in: [
          'CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED',
          'PICKING', 'PACKING', 'PACKED', 'ASSIGNED', 'PICKED_UP',
          'IN_TRANSIT', 'FAILED_DELIVERY', 'RE_ATTEMPT',
        ] },
      },
      select: {
        id: true,
        status: true,
        buyerId: true,
        items: { select: { id: true, productId: true, quantity: true, substituteOfProductId: true } },
      },
    });
    const openDemandByProduct = new Map<string, number>();
    const openOrderById = new Map(openOrders.map((order) => [order.id, order]));
    for (const order of openOrders) {
      for (const item of order.items) {
        openDemandByProduct.set(
          item.productId,
          (openDemandByProduct.get(item.productId) ?? 0) + item.quantity,
        );
      }
    }

    // A short pick is recorded on PicklistItem, while the commercial OrderItem
    // and its HARD reservation remain unchanged. Once the order leaves the
    // picking/packing floor, flag a short line unless a persisted substitution
    // on the order covers the unpicked quantity. Never release stock or alter
    // payment/order quantities from this read-only report.
    const picklists = openOrders.length
      ? await prisma.picklist.findMany({
          where: { orderId: { in: openOrders.map((order) => order.id) } },
          select: {
            orderId: true,
            items: { select: { productId: true, quantity: true, pickedQty: true, reason: true } },
          },
        })
      : [];
    for (const picklist of picklists) {
      const order = openOrderById.get(picklist.orderId);
      if (!order) continue;
      const floorStillOpen = order.status === 'PICKING' || order.status === 'PACKING';
      for (const picked of picklist.items) {
        const shortQty = picked.quantity - picked.pickedQty;
        if (shortQty <= 0 || floorStillOpen) continue;
        const substitutedQty = order.items
          .filter((item) => item.substituteOfProductId === picked.productId)
          .reduce((total, item) => total + item.quantity, 0);
        if (substitutedQty >= shortQty) continue;

        discrepancies.push({
          kind: 'picklist_short_pick_unresolved',
          detail: 'order ' + order.id + ', product ' + picked.productId +
            ': requested=' + picked.quantity + ', picked=' + picked.pickedQty +
            ', unpicked=' + shortQty + ', substitutionQty=' + substitutedQty +
            ', reason=' + (picked.reason ?? 'not recorded') +
            '; order line and HARD stock remain at the original quantity',
        });
      }
    }

    for (const [productId, expectedHard] of openDemandByProduct) {
      const actualHard = byProduct.get(productId)?.hard ?? 0;
      if (actualHard < expectedHard) {
        discrepancies.push({
          kind: 'hard_reservation_aggregate_shortfall',
          detail: 'product ' + productId + ': openOrderDemand=' + expectedHard +
            ', aggregateHardReserved=' + actualHard + ', shortfall=' + (expectedHard - actualHard),
        });
      }
    }

    const orders = await prisma.order.findMany({
      where: { storeId, status: { in: ['CANCELLED', 'DELIVERED', 'RETURNED'] } },
      select: {
        id: true,
        buyerId: true,
        status: true,
        items: { select: { id: true, productId: true, quantity: true, substituteOfProductId: true } },
      },
    });
    // Substitution journals outlive the active fulfilment states. Include every
    // order with a persisted substitution line (including SETTLEMENT_PENDING,
    // SETTLED and REFUNDED) without broadening the terminal-hook state scan.
    const substitutedOrders = await prisma.order.findMany({
      where: {
        storeId,
        items: { some: { substituteOfProductId: { not: null } } },
      },
      select: {
        id: true,
        buyerId: true,
        status: true,
        items: { select: { id: true, productId: true, quantity: true, substituteOfProductId: true } },
      },
    });
    const substitutionOrdersById = new Map(
      [...openOrders, ...orders, ...substitutedOrders].map((order) => [order.id, order]),
    );
    const substitutionOrders = [...substitutionOrdersById.values()];
    const orderIds = orders.map((order) => order.id);
    const returnOrderIds = orders.filter((order) => order.status === 'RETURNED').map((order) => order.id);

    const sourceEvents = orderIds.length
      ? await prisma.orderEvent.findMany({
          where: {
            orderId: { in: orderIds },
            toStatus: { in: ['CANCELLED', 'DELIVERED', 'RETURNED'] },
          },
          select: { orderId: true, fromStatus: true, toStatus: true, createdAt: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
      : [];
    const sourceEventByStatus = new Map<string, { fromStatus: string; createdAt: Date }>();
    for (const event of sourceEvents) {
      const key = event.orderId + ':' + event.toStatus;
      if (!sourceEventByStatus.has(key)) {
        sourceEventByStatus.set(key, { fromStatus: event.fromStatus, createdAt: event.createdAt });
      }
    }

    const returnRequests = returnOrderIds.length
      ? await prisma.returnRequest.findMany({
          where: { orderId: { in: returnOrderIds } },
          select: { orderId: true, orderItemIds: true },
        })
      : [];
    const returnItemIdsByOrder = new Map<string, string[]>();
    for (const request of returnRequests) {
      returnItemIdsByOrder.set(request.orderId, request.orderItemIds);
    }

    // Request-scoped add-items mutations own their durable intent and stock
    // operation identity. Include all states so a read-only report can
    // distinguish an unstarted PREPARED request from a later side-effect
    // boundary that must already have a StockOperation journal.
    const addItemsMutationRows = await prisma.orderMutationIdempotency.findMany({
      where: { order: { is: { storeId } } },
      select: {
        id: true,
        orderId: true,
        buyerId: true,
        key: true,
        state: true,
        stockOperationKey: true,
        pricedLines: true,
        addTotalPaisa: true,
        updatedAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 501,
    });
    if (addItemsMutationRows.length > 500) {
      discrepancies.push({
        kind: 'add_items_reconciliation_scan_capped',
        detail: 'store ' + storeId + ': latest 500 add-items mutations were inspected; older rows require a subsequent paged audit',
      });
    }
    const addItemsMutations = addItemsMutationRows.slice(0, 500);

    const operationKeys = new Set<string>();
    for (const mutation of addItemsMutations) {
      operationKeys.add(mutation.stockOperationKey + ':promote');
      operationKeys.add(mutation.stockOperationKey + ':reserve');
      // Include unexpected compensation journals, not only required ones.
      operationKeys.add(mutation.stockOperationKey + ':rollback');
    }
    for (const order of orders) {
      if (order.status === 'CANCELLED') operationKeys.add(order.id + ':CANCELLED');
      else if (order.status === 'DELIVERED') operationKeys.add(order.id + ':DELIVERED');
      else if (order.status === 'RETURNED') {
        operationKeys.add(order.id + ':RETURNED');
        operationKeys.add(order.id + ':RETURNED:restock');
      }
    }
    // Substitution reserve can be either SOFT→HARD promote or AVAILABLE→HARD
    // reserve. The buyer holderKey is part of the promote request hash.
    for (const order of substitutionOrders) {
      for (const item of order.items) {
        if (!item.substituteOfProductId) continue;
        const base = order.id + ':SUBSTITUTE:' + item.substituteOfProductId;
        operationKeys.add(base + ':promote');
        operationKeys.add(base + ':reserve');
        operationKeys.add(base + ':release');
        operationKeys.add(base + ':rollback');
      }
    }

    const operations = operationKeys.size > 0
      ? await prisma.stockOperation.findMany({
          where: { operationKey: { in: [...operationKeys] } },
          select: { operationKey: true, storeId: true, kind: true, status: true, requestHash: true, response: true },
        })
      : [];
    const operationByKey = new Map<string, (typeof operations)[number]>();
    for (const operation of operations) {
      operationByKey.set(operation.operationKey, operation);
    }

    const fullLinesByOrder = new Map<string, Map<string, number>>();
    for (const order of orders) {
      fullLinesByOrder.set(
        order.id,
        mergeReconciliationLines(order.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        }))),
      );
    }
    const returnedLinesByOrder = new Map<string, Map<string, number>>();
    for (const order of orders.filter((candidate) => candidate.status === 'RETURNED')) {
      const selectedIds = returnItemIdsByOrder.get(order.id) ?? [];
      const selectedItems = selectedIds.length > 0
        ? order.items.filter((item) => selectedIds.includes(item.id))
        : order.items;
      if (selectedIds.length > 0 && selectedItems.length !== new Set(selectedIds).size) {
        discrepancies.push({
          kind: 'return_item_selection_mismatch',
          detail: 'order ' + order.id + ': persisted return item IDs do not all match current order lines',
        });
      }
      returnedLinesByOrder.set(
        order.id,
        mergeReconciliationLines(selectedItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        }))),
      );
    }

    const inspectExpected = (
      operationKey: string,
      expectedKind: string,
      expectedLines: Map<string, number>,
      sourceEventAt: Date | null,
      expectedRequestHash?: string,
    ): void => {
      const operation = operationByKey.get(operationKey);
      if (!operation) {
        stuckOperations.push({
          operationKey,
          kind: expectedKind,
          createdAt: sourceEventAt?.toISOString() ?? null,
        });
        return;
      }
      inspectTerminalStockOperation(
        storeId,
        operationKey,
        expectedKind,
        expectedLines,
        operation,
        discrepancies,
        expectedRequestHash,
      );
    };

    for (const order of orders) {
      const sourceEvent = sourceEventByStatus.get(order.id + ':' + order.status);
      if (order.status === 'CANCELLED') {
        inspectExpected(
          order.id + ':CANCELLED',
          'release',
          fullLinesByOrder.get(order.id) ?? new Map(),
          sourceEvent?.createdAt ?? null,
        );
        continue;
      }
      if (order.status === 'DELIVERED') {
        inspectExpected(
          order.id + ':DELIVERED',
          'consume',
          fullLinesByOrder.get(order.id) ?? new Map(),
          sourceEvent?.createdAt ?? null,
        );
        continue;
      }

      // OrderEvent is authoritative for RTO release vs customer-return restock.
      // A persisted ReturnRequest identifies the post-delivery path for legacy
      // rows whose source status event is missing.
      const fromStatus = sourceEvent?.fromStatus;
      const isRto = fromStatus === 'FAILED_DELIVERY' || fromStatus === 'RE_ATTEMPT';
      const isCustomerReturn = fromStatus === 'RETURN_REQUESTED' ||
        (!sourceEvent && returnItemIdsByOrder.has(order.id));

      if (isRto || isCustomerReturn) {
        const expectedKey = isRto ? order.id + ':RETURNED' : order.id + ':RETURNED:restock';
        const oppositeKey = isRto ? order.id + ':RETURNED:restock' : order.id + ':RETURNED';
        const expectedKind = isRto ? 'release' : 'restock';
        const expectedLines = isRto
          ? (fullLinesByOrder.get(order.id) ?? new Map())
          : (returnedLinesByOrder.get(order.id) ?? new Map());
        inspectExpected(
          expectedKey,
          expectedKind,
          expectedLines,
          sourceEvent?.createdAt ?? null,
        );
        if (operationByKey.has(oppositeKey)) {
          discrepancies.push({
            kind: 'unexpected_stock_operation',
            detail: 'order ' + order.id + ': found ' + oppositeKey + ', but the persisted return path expects ' + expectedKey,
          });
        }
        continue;
      }

      // Legacy RETURNED rows without a source event or ReturnRequest cannot be
      // assigned an RTO/return meaning safely. Journal-key presence alone does
      // not prove which business effect was required, so always surface the
      // ambiguity and leave the row for manual investigation.
      const releaseKey = order.id + ':RETURNED';
      const restockKey = order.id + ':RETURNED:restock';
      const candidates = [releaseKey, restockKey].filter((key) => operationByKey.has(key));
      if (candidates.length > 1) {
        discrepancies.push({
          kind: 'multiple_return_stock_effects',
          detail: 'order ' + order.id + ': both RTO release and customer-return restock journals exist; inspect for duplicate stock movement',
        });
      }
      discrepancies.push({
        kind: 'return_stock_effect_ambiguous',
        detail: 'order ' + order.id + ': no source OrderEvent or ReturnRequest identifies whether RTO release or customer-return restock was expected; candidate journals=' + (candidates.join(', ') || 'none'),
      });
    }

    // Validate add-items saga journals against immutable server-priced lines.
    // PREPARED may legitimately have no stock operation yet; later states
    // require one successful reserve/promote journal. COMPENSATING and FAILED
    // also require the deterministic rollback release journal.
    for (const mutation of addItemsMutations) {
      const baseKey = mutation.stockOperationKey;
      const expectedKey = mutation.orderId + ':ADD_ITEMS:' + mutation.key;
      if (baseKey !== expectedKey) {
        discrepancies.push({
          kind: 'add_items_stock_operation_key_mismatch',
          detail: 'mutation ' + mutation.id + ': stockOperationKey is not scoped to its order/request key',
        });
        continue;
      }

      if (!Array.isArray(mutation.pricedLines) || mutation.pricedLines.length === 0) {
        discrepancies.push({
          kind: 'add_items_priced_lines_invalid',
          detail: 'mutation ' + mutation.id + ': persisted pricedLines is not a non-empty array',
        });
        continue;
      }
      const mergedLines = new Map<string, number>();
      let pricedTotalPaisa = 0;
      let linesValid = true;
      for (const rawLine of mutation.pricedLines) {
        if (!rawLine || typeof rawLine !== 'object') {
          linesValid = false;
          break;
        }
        const line = rawLine as { productId?: unknown; quantity?: unknown; unitPricePaisa?: unknown };
        if (
          typeof line.productId !== 'string' ||
          line.productId.length === 0 ||
          !Number.isSafeInteger(line.quantity) ||
          (line.quantity as number) <= 0 ||
          !Number.isSafeInteger(line.unitPricePaisa) ||
          (line.unitPricePaisa as number) < 0
        ) {
          linesValid = false;
          break;
        }
        mergedLines.set(
          line.productId,
          (mergedLines.get(line.productId) ?? 0) + (line.quantity as number),
        );
        pricedTotalPaisa += (line.quantity as number) * (line.unitPricePaisa as number);
      }
      if (!linesValid || mergedLines.size === 0 || !Number.isSafeInteger(pricedTotalPaisa)) {
        discrepancies.push({
          kind: 'add_items_priced_lines_invalid',
          detail: 'mutation ' + mutation.id + ': one or more persisted priced lines are malformed or exceed safe integer bounds',
        });
        continue;
      }
      if (pricedTotalPaisa !== mutation.addTotalPaisa) {
        discrepancies.push({
          kind: 'add_items_priced_total_mismatch',
          detail: 'mutation ' + mutation.id + ': priced line total=' + pricedTotalPaisa +
            ', recorded addTotalPaisa=' + mutation.addTotalPaisa,
        });
      }

      const promoteKey = baseKey + ':promote';
      const reserveKey = baseKey + ':reserve';
      const rollbackKey = baseKey + ':rollback';
      const promoteOperation = operationByKey.get(promoteKey);
      const reserveOperation = operationByKey.get(reserveKey);
      const reserveCandidates = [
        ...(promoteOperation ? [{ key: promoteKey, kind: 'promote' as const }] : []),
        ...(reserveOperation ? [{ key: reserveKey, kind: 'reserve' as const }] : []),
      ];
      const reserveRequired = mutation.state !== 'PREPARED';
      if (reserveCandidates.length === 0 && reserveRequired) {
        stuckOperations.push({
          operationKey: baseKey,
          kind: 'add_items_reserve_or_promote',
          createdAt: mutation.updatedAt.toISOString(),
        });
        discrepancies.push({
          kind: 'add_items_stock_operation_missing',
          detail: 'mutation ' + mutation.id + ' in state ' + mutation.state +
            ': neither replacement SOFT-hold promotion nor AVAILABLE reservation is journalled',
        });
      }
      if (reserveCandidates.length > 1) {
        discrepancies.push({
          kind: 'multiple_add_items_reservation_operations',
          detail: 'mutation ' + mutation.id + ': both promote and reserve journals exist for one request',
        });
      }
      for (const candidate of reserveCandidates) {
        const expectedRequestHash = sha256(JSON.stringify({
          storeId,
          lines: [...mergedLines.entries()],
          ...(candidate.kind === 'promote' ? { holderKey: mutation.buyerId } : {}),
        }));
        inspectExpected(
          candidate.key,
          candidate.kind,
          mergedLines,
          mutation.updatedAt,
          expectedRequestHash,
        );
      }

      const rollbackOperation = operationByKey.get(rollbackKey);
      const rollbackRequired = mutation.state === 'COMPENSATING' || mutation.state === 'FAILED';
      if (rollbackRequired) {
        inspectExpected(rollbackKey, 'release', mergedLines, mutation.updatedAt);
      } else if (rollbackOperation) {
        discrepancies.push({
          kind: 'unexpected_add_items_compensation_operation',
          detail: 'mutation ' + mutation.id + ' in state ' + mutation.state +
            ' has a rollback journal even though compensation is not recorded as required',
        });
        inspectExpected(rollbackKey, 'release', mergedLines, mutation.updatedAt);
      }
    }

    await inspectStaleCreateReservations(storeId, reconciliationNow, discrepancies, stuckOperations);
    await inspectUnlinkedSubstitutionReservations(storeId, reconciliationNow, discrepancies, stuckOperations);

    // Current OrderItem rows preserve the original product after substitution.
    // The Order substitution service updates all commercial lines for a source
    // product and records one aggregate stock operation per source SKU. Group
    // duplicate lines before validating that single durable journal identity.
    // The two reserve keys reflect the successful paths in reserveWithFallback:
    // SOFT→HARD promote or AVAILABLE→HARD reserve.
    for (const order of substitutionOrders) {
      const substitutions = new Map<string, Map<string, number>>();
      for (const item of order.items) {
        const fromProductId = item.substituteOfProductId;
        if (!fromProductId) continue;
        const targets = substitutions.get(fromProductId) ?? new Map<string, number>();
        targets.set(item.productId, (targets.get(item.productId) ?? 0) + item.quantity);
        substitutions.set(fromProductId, targets);
      }

      for (const [fromProductId, targets] of substitutions) {
        const base = order.id + ':SUBSTITUTE:' + fromProductId;
        const promoteKey = base + ':promote';
        const reserveKey = base + ':reserve';
        const releaseKey = base + ':release';
        const rollbackKey = base + ':rollback';
        const totalQuantity = [...targets.values()].reduce((total, quantity) => total + quantity, 0);

        // A successful reserve journal does not prove the stock is still
        // reserved when a rollback also exists for the committed substitution.
        const rollbackOperation = operationByKey.get(rollbackKey);
        if (rollbackOperation) {
          discrepancies.push({
            kind: 'unexpected_substitution_compensation_operation',
            detail: 'order ' + order.id + ': committed substitution for ' + fromProductId +
              ' has rollback journal ' + rollbackKey + '; verify replacement stock before repair',
          });
        }

        if (targets.size !== 1) {
          discrepancies.push({
            kind: 'multiple_substitution_targets',
            detail: 'order ' + order.id + ': source product ' + fromProductId +
              ' is represented by multiple replacement SKUs (' + [...targets.keys()].join(', ') +
              '); one source-keyed reserve journal cannot prove the split',
          });
        } else {
          const [toProductId, quantity] = [...targets.entries()][0]!;
          const replacementLines = new Map([[toProductId, quantity]]);
          if (rollbackOperation) {
            inspectExpected(rollbackKey, 'release', replacementLines, null);
          }
          const promoteOperation = operationByKey.get(promoteKey);
          const reserveOperation = operationByKey.get(reserveKey);
          const reserveCandidates = [
            ...(promoteOperation ? [{ key: promoteKey, kind: 'promote' as const, operation: promoteOperation }] : []),
            ...(reserveOperation ? [{ key: reserveKey, kind: 'reserve' as const, operation: reserveOperation }] : []),
          ];

          if (reserveCandidates.length === 0) {
            discrepancies.push({
              kind: 'substitution_reserve_operation_missing',
              detail: 'order ' + order.id + ': no replacement reserve/promote journal exists for ' +
                fromProductId + ' → ' + toProductId,
            });
          } else {
            if (reserveCandidates.length > 1) {
              discrepancies.push({
                kind: 'multiple_substitution_reserve_operations',
                detail: 'order ' + order.id + ': both reserve and promote journals exist for original product ' + fromProductId,
              });
            }
            for (const candidate of reserveCandidates) {
              const expectedRequestHash = sha256(JSON.stringify({
                storeId,
                lines: [...replacementLines.entries()],
                ...(candidate.kind === 'promote' ? { holderKey: order.buyerId } : {}),
              }));
              inspectExpected(
                candidate.key,
                candidate.kind,
                replacementLines,
                null,
                expectedRequestHash,
              );
            }
          }
        }

        // The original stock release covers every commercial line updated by
        // the source-product substitution, regardless of the replacement split.
        inspectExpected(
          releaseKey,
          'release',
          new Map([[fromProductId, totalQuantity]]),
          null,
        );
      }
    }
  }

  return {
    storeId,
    checkedAt: reconciliationNow.toISOString(),
    discrepancies,
    stuckOperations,
  };
}