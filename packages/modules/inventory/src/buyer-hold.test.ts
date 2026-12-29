import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureBuyerHold, prepareBuyerHoldRelease, SOFT_HOLD_MS } from './service.js';

const transaction = vi.hoisted(() => vi.fn());
const findMany = vi.hoisted(() => vi.fn());
vi.mock('@faltu/db', () => ({ prisma: { $transaction: transaction, stockSlot: { findMany } } }));

const now = new Date('2026-12-26T12:00:00Z');
const until = new Date(now.getTime() + SOFT_HOLD_MS);
const sku = { storeId: 'store', productId: 'sku' };
const buyerSlot = { ...sku, status: 'SOFT', holderKey: 'buyer' };
const ensure = (target: number) => ensureBuyerHold(sku.storeId, sku.productId, 'buyer', target);

describe('buyer cart release after a successful cart write', () => {
  const decrease = [{ productId: sku.productId, quantity: 1 }];
  const prepare = () => prepareBuyerHoldRelease(sku.storeId, decrease, 'buyer');
  const held = { id: 'slot', productId: sku.productId, version: 4, quantity: 2, reservedUntil: until };
  let available: number;
  const updateMany = vi.fn(async ({ where, data }) => {
    if ((where.id !== undefined && held.id !== where.id) ||
        (where.version !== undefined && held.version !== where.version) ||
        (where.reservedUntil && held.reservedUntil <= where.reservedUntil.gt) ||
        held.quantity < where.quantity.gte) return { count: 0 };
    held.quantity -= data.quantity.decrement;
    return { count: 1 };
  });
  const upsert = vi.fn(async ({ create, update }) => {
    if (create.status === 'AVAILABLE') available += update.quantity.increment;
    else {
      held.version += update.version?.increment ?? 0;
      held.reservedUntil = update.reservedUntil ?? held.reservedUntil;
    }
    return { ...held };
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.clearAllMocks();
    available = 0;
    Object.assign(held, { id: 'slot', version: 4, quantity: 2, reservedUntil: until });
    findMany.mockImplementation(async () => [{ ...held }]);
    transaction.mockImplementation(async run => run({ stockSlot: { updateMany, upsert } }));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('protects both units when a later increase reuses the hold before a delayed decrease releases', async () => {
    const release = await prepare();
    vi.advanceTimersByTime(1_000);
    expect(await ensure(2)).toBe(true);
    expect(await release()).toBe(false);
    expect(held.quantity).toBe(2);
    expect(available).toBe(0);
    expect(held.reservedUntil).toEqual(until);
  });

  it('returns the requested units only once and keeps the remaining TTL', async () => {
    const release = await prepare();
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: sku.storeId, holderKey: 'buyer', status: 'SOFT', productId: { in: ['sku'] },
        quantity: { gt: 0 }, reservedUntil: { gt: now } },
    }));
    expect(await Promise.all([release(), release()])).toEqual([true, true]);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { ...buyerSlot, id: 'slot', version: 4, quantity: { gte: 1 }, reservedUntil: { gt: now } },
      data: { quantity: { decrement: 1 } },
    });
    expect(held.quantity).toBe(1);
    expect(held.reservedUntil).toEqual(until);
    expect(available).toBe(1);
  });

  it('allows two distinct decreases of the same hold to finish in reverse order', async () => {
    const first = await prepare();
    const second = await prepare();
    expect(await second()).toBe(true);
    expect(await first()).toBe(true);
    expect(held.quantity).toBe(0);
    expect(available).toBe(2);
  });

  it('skips replaced or expired rows without crediting available stock', async () => {
    const replaced = await prepare();
    held.id = 'other';
    expect(await replaced()).toBe(false);
    const expired = await prepare();
    vi.setSystemTime(until);
    expect(await expired()).toBe(false);
    expect(held.quantity).toBe(2);
    expect(available).toBe(0);
  });

  it('never releases a later reservation when no live hold was captured', async () => {
    findMany.mockResolvedValueOnce([]);
    const missing = await prepare();
    expect(await missing()).toBe(false);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('locks in product order and returns only the unchanged units of a mixed clear', async () => {
    findMany.mockResolvedValueOnce([{ ...held }, { id: 'old', productId: 'a', version: 2 }]);
    const release = await prepareBuyerHoldRelease(sku.storeId, [
      ...decrease, { productId: 'missing', quantity: 1 }, { productId: 'a', quantity: 1 }, ...decrease,
    ], 'buyer');
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(await release()).toBe(false);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls.map(([input]) => input.where.productId)).toEqual(['a', 'sku']);
    expect(held.quantity).toBe(0);
    expect(available).toBe(2);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0]?.[0].create).toEqual({ ...sku, status: 'AVAILABLE', holderKey: '', quantity: 2 });
  });

  it('rejects empty holders and invalid quantities without touching stock', async () => {
    const unscoped = await prepareBuyerHoldRelease(sku.storeId, decrease, ' ');
    const negative = await prepareBuyerHoldRelease(sku.storeId, [{ productId: sku.productId, quantity: -1 }], 'buyer');
    expect(await unscoped()).toBe(false);
    expect(await negative()).toBe(false);
    expect(findMany).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});

interface Hold { quantity: number; reservedUntil: Date | null }

// A single buyer/SKU fixture. Its UPSERT holds a row lock until the transaction
// returns. Only successful transactions publish their two stock changes.
function fixture(available: number, held: Hold | null = null) {
  const state = { available, held };
  let turn = Promise.resolve();
  const debits: number[] = [];
  const afterDebit = vi.fn();
  transaction.mockImplementation(async (run) => {
    let unlock: (() => void) | undefined;
    let draft: typeof state;
    const upsert = vi.fn(async ({ where, create, update }) => {
      expect(where).toEqual({ storeId_productId_status_holderKey: buyerSlot });
      expect(create).toMatchObject({ ...buyerSlot, quantity: 0 });
      expect(update).toEqual({ version: { increment: 1 } });
      const previous = turn;
      turn = new Promise<void>(resolve => { unlock = resolve; });
      await previous;
      draft = { ...state, held: state.held ?? { quantity: 0, reservedUntil: null } };
      return draft.held;
    });
    const updateMany = vi.fn(async ({ where, data }) => {
      if (where.status === 'AVAILABLE') {
        const delta = data.quantity.decrement;
        expect(where).toEqual({ ...sku, status: 'AVAILABLE', holderKey: '', quantity: { gte: delta } });
        if (draft.available < delta) return { count: 0 };
        debits.push(delta);
        draft.available -= delta;
        afterDebit();
      } else {
        expect(where).toMatchObject({ ...buyerSlot, quantity: draft.held?.quantity });
        if (draft.held?.quantity && (draft.held.reservedUntil ?? now) <= where.reservedUntil.gt) {
          return { count: 0 };
        }
        draft.held = data;
      }
      return { count: 1 };
    });
    try {
      const result = await run({ stockSlot: { upsert, updateMany } });
      Object.assign(state, draft!);
      return result;
    } finally {
      unlock?.();
    }
  });
  return { state, debits, afterDebit };
}

describe('ensureBuyerHold', () => {
  beforeEach(() => {
    transaction.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('serializes two simultaneous adds to the same target with only one decrement', async () => {
    const { state, debits } = fixture(2);
    expect(await Promise.all([ensure(1), ensure(1)])).toEqual([true, true]);
    expect(debits).toEqual([1]);
    expect(state).toEqual({ available: 1, held: { quantity: 1, reservedUntil: until } });
  });

  it('tops up only the difference and preserves live surplus on an older retry', async () => {
    const { state, debits } = fixture(2, { quantity: 2, reservedUntil: until });
    expect(await ensure(3)).toBe(true);
    expect(await ensure(1)).toBe(true);
    expect(debits).toEqual([1]);
    expect(state).toEqual({ available: 1, held: { quantity: 3, reservedUntil: until } });
  });

  it('rolls back first creation when stock is insufficient', async () => {
    const { state } = fixture(1);
    expect(await ensure(2)).toBe(false);
    expect(state).toEqual({ available: 1, held: null });
  });

  it('does not revive expired or undated holds', async () => {
    for (const reservedUntil of [new Date(now.getTime() - 1), now, null]) {
      const { state, debits } = fixture(2, { quantity: 1, reservedUntil });
      expect(await ensure(1)).toBe(false);
      expect(debits).toEqual([]);
      expect(state).toEqual({ available: 2, held: { quantity: 1, reservedUntil } });
    }
  });

  it('rolls back an available debit if the hold expires during the transaction', async () => {
    const { state, afterDebit } = fixture(1, { quantity: 1, reservedUntil: until });
    afterDebit.mockImplementationOnce(() => vi.setSystemTime(until));
    expect(await ensure(2)).toBe(false);
    expect(state).toEqual({ available: 1, held: { quantity: 1, reservedUntil: until } });
  });

  it('retries a first-creation collision once and propagates unknown DB errors', async () => {
    const { debits } = fixture(2, { quantity: 1, reservedUntil: until });
    transaction.mockRejectedValueOnce({ code: 'P2002' });
    expect(await ensure(1)).toBe(true);
    expect(debits).toEqual([]);
    expect(transaction).toHaveBeenCalledTimes(2);
    transaction.mockRejectedValueOnce(new Error('commit uncertain'));
    await expect(ensure(2)).rejects.toThrow('commit uncertain');
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid identities and target quantities before touching stock', async () => {
    for (const target of [-1, 0, 1.5, NaN, 2_147_483_648]) expect(await ensure(target)).toBe(false);
    expect(await ensureBuyerHold(' ', 'sku', 'buyer', 1)).toBe(false);
    expect(await ensureBuyerHold('store', '', 'buyer', 1)).toBe(false);
    expect(await ensureBuyerHold('store', 'sku', '', 1)).toBe(false);
    expect(transaction).not.toHaveBeenCalled();
  });
});
