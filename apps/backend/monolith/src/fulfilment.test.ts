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
  it('delegates keyed operations once and never falls back after false or an ambiguous failure', async () => {
    const promote = vi.fn<StockLinesFn>().mockResolvedValue(false);
    const reserve = vi.fn<StockLinesFn>().mockResolvedValue(true);
    const atomic = vi.fn<StockLinesFn>().mockResolvedValueOnce(true).mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('unknown commit'));
    const run = () => reserveWithFallback(promote, reserve, atomic, 'grocery', LINES, 'buyer-1', 'order-1:reserve');
    await expect(run()).resolves.toBe(true);
    await expect(run()).resolves.toBe(false);
    await expect(run()).rejects.toThrow('unknown commit');
    expect(atomic).toHaveBeenCalledTimes(3);
    expect(atomic).toHaveBeenCalledWith('grocery', LINES, 'buyer-1', 'order-1:reserve');
    await expect(reserveWithFallback(promote, reserve, atomic, 'grocery', LINES, undefined, 'key')).rejects.toThrow();
    await expect(reserveWithFallback(promote, reserve, atomic, 'grocery', LINES, 'buyer-1', '')).rejects.toThrow();
    expect(atomic).toHaveBeenCalledTimes(3);
    expect(promote).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });

  it.each([
    'order-1:ADD_ITEMS:request-1',
    'order-1:SUBSTITUTE:old-sku',
  ])('%s: does not reserve a committed logical intent again when a new SOFT hold appears', async (operationKey) => {
    const journal = new Set<string>();
    const stock = { soft: 0, available: 10, hard: 0 };
    const atomic = vi.fn<StockLinesFn>(async (_storeId, lines, _holderKey, key) => {
      if (!key) throw new Error('expected durable operation key');
      if (journal.has(key)) return true;
      const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
      const source = stock.soft >= quantity ? 'soft' : 'available';
      if (stock[source] < quantity) return false;
      stock[source] -= quantity;
      stock.hard += quantity;
      journal.add(key);
      return true;
    });
    const promote = vi.fn<StockLinesFn>();
    const reserve = vi.fn<StockLinesFn>();
    const retry = () => reserveWithFallback(promote, reserve, atomic, 'grocery', LINES, 'buyer-1', operationKey);

    expect(await retry()).toBe(true);
    stock.available -= 2;
    stock.soft += 2;
    expect(await retry()).toBe(true);
    expect(stock).toEqual({ available: 6, soft: 2, hard: 2 });
    expect(journal.size).toBe(1);
    expect(promote).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });

  it('preserves unkeyed promotion and fallback', async () => {
    const promote = vi.fn<StockLinesFn>().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const reserve = vi.fn<StockLinesFn>().mockResolvedValue(true);
    const atomic = vi.fn<StockLinesFn>();
    const run = () => reserveWithFallback(promote, reserve, atomic, 'grocery', LINES, 'buyer-1');
    await expect(run()).resolves.toBe(true);
    expect(reserve).not.toHaveBeenCalled();
    await expect(run()).resolves.toBe(true);
    expect(reserve).toHaveBeenCalledWith('grocery', LINES, undefined, undefined);
    expect(promote).toHaveBeenCalledTimes(2);
    expect(atomic).not.toHaveBeenCalled();
  });
});
