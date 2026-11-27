import { describe, it, expect, vi } from 'vitest';
import { reserveWithFallback, whenStocked, type IsMenuStore, type StockLinesFn } from './fulfilment.js';

const LINES = [{ productId: 'p1', quantity: 2 }];

function menu(ids: string[]): IsMenuStore {
  return async (storeId) => ids.includes(storeId);
}

describe('whenStocked (fulfilment fork)', () => {
  it('Mode F: every hook no-ops and reports success', async () => {
    const inner = vi.fn<StockLinesFn>().mockResolvedValue(true);
    const wrapped = whenStocked(menu(['resto']), inner);

    await expect(wrapped('resto', LINES)).resolves.toBe(true);
    expect(inner).not.toHaveBeenCalled();
  });

  it('Mode Q: every hook still reaches inventory', async () => {
    const inner = vi.fn<StockLinesFn>().mockResolvedValue(true);
    const wrapped = whenStocked(menu(['resto']), inner);

    await expect(wrapped('grocery', LINES)).resolves.toBe(true);
    expect(inner).toHaveBeenCalledWith('grocery', LINES);
  });

  it('release no-ops for Mode F so a failed insert frees nothing', async () => {
    const inner = vi.fn<StockLinesFn>().mockResolvedValue(true);
    const release = whenStocked(menu(['resto']), inner);

    await expect(release('resto', LINES)).resolves.toBe(true);
    expect(inner).not.toHaveBeenCalled();
  });

  it('propagates a Mode Q inventory failure (409 INSUFFICIENT_STOCK)', async () => {
    const inner = vi.fn<StockLinesFn>().mockResolvedValue(false);
    const reserve = whenStocked(menu(['resto']), inner);

    await expect(reserve('grocery', LINES)).resolves.toBe(false);
  });
});


describe('reserveWithFallback (durable operation identity)', () => {
  it('uses distinct stable journal keys for promotion and fallback reservation', async () => {
    const promote = vi.fn<StockLinesFn>().mockResolvedValue(false);
    const reserve = vi.fn<StockLinesFn>().mockResolvedValue(true);

    await expect(
      reserveWithFallback(promote, reserve, 'grocery', LINES, 'buyer-1', 'order-1:reserve'),
    ).resolves.toBe(true);

    expect(promote).toHaveBeenCalledWith('grocery', LINES, 'buyer-1', 'order-1:reserve:promote');
    expect(reserve).toHaveBeenCalledWith('grocery', LINES, undefined, 'order-1:reserve:reserve');
  });

  it.each([
    'order-1:ADD_ITEMS:request-1',
    'order-1:SUBSTITUTE:old-sku',
  ])('%s: does not reserve a committed logical intent again when a new SOFT hold appears', async (operationKey) => {
    // Model the existing per-operation journal: each suffix is individually
    // replay-safe, but different suffixes can both move stock.
    const journal = new Set<string>();
    const stock = { soft: 0, available: 10, hard: 0 };
    const move = (kind: 'soft' | 'available'): StockLinesFn =>
      async (_storeId, lines, _holderKey, key) => {
        if (!key) throw new Error('expected durable operation key');
        if (journal.has(key)) return true;
        const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
        if (stock[kind] < quantity) return false;
        stock[kind] -= quantity;
        stock.hard += quantity;
        journal.add(key);
        return true;
      };
    const promote = move('soft');
    const reserve = move('available');
    const retry = () => reserveWithFallback(
      promote, reserve, 'grocery', LINES, 'buyer-1', operationKey,
    );

    expect(await retry()).toBe(true);
    // Another cart operation creates a new hold between the initial commit
    // and a retry of the same add-items or substitution reservation.
    stock.available -= 2;
    stock.soft += 2;
    expect(await retry()).toBe(true);
    expect(stock).toEqual({ available: 6, soft: 2, hard: 2 });
    expect(journal.size).toBe(1);
  });

  it('does not run fallback reservation when a SOFT hold is promoted', async () => {
    const promote = vi.fn<StockLinesFn>().mockResolvedValue(true);
    const reserve = vi.fn<StockLinesFn>().mockResolvedValue(true);

    await expect(
      reserveWithFallback(promote, reserve, 'grocery', LINES, 'buyer-1', 'order-1:reserve'),
    ).resolves.toBe(true);

    expect(promote).toHaveBeenCalledOnce();
    expect(reserve).not.toHaveBeenCalled();
  });
});
