import { describe, it, expect, vi } from 'vitest';
import { whenStocked, type IsMenuStore, type StockLinesFn } from './fulfilment.js';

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
