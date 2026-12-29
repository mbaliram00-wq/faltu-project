import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateCartStock } from '@faltu/modules/cart';
import { getBuyerStock } from '@faltu/modules/inventory';
import { getAvailableForCart } from './cart-stock.js';

vi.mock('@faltu/modules/inventory', () => ({ getBuyerStock: vi.fn() }));

describe('buyer-specific grocery limits', () => {
  const lines = [{ productId: 'a', quantity: 1 }, { productId: 'b', quantity: 1 }];
  beforeEach(() => { vi.resetAllMocks(); });

  it('credits held stock on edits, including the last unit', async () => {
    vi.mocked(getBuyerStock).mockResolvedValue({ a: { held: 1, available: 1 }, b: { held: 1, available: 0 } });
    await expect(getAvailableForCart('shop', ['a', 'b'], 'alice')).resolves.toEqual({ a: 2, b: 1 });
    expect(getBuyerStock).toHaveBeenCalledWith('shop', ['a', 'b'], 'alice');
  });

  it.each(['available', 'held'] as const)('allows a basket fully backed by %s', async (source) => {
    const level = { held: 0, available: 0, [source]: 1 };
    vi.mocked(getBuyerStock).mockResolvedValue({ a: level, b: level });
    await expect(getAvailableForCart('shop', ['a', 'b'], 'alice', lines)).resolves.toEqual({ a: 1, b: 1 });
  });

  it('credits a mixed basket only up to what the atomic reservation can cover', async () => {
    vi.mocked(getBuyerStock).mockResolvedValue({ a: { held: 1, available: 0 }, b: { held: 0, available: 1 } });
    const limits = await getAvailableForCart('shop', ['a', 'b'], 'alice', lines);
    expect(limits).toEqual({ a: 1, b: 1 });
    expect(evaluateCartStock(lines, limits).ok).toBe(true);
    expect(evaluateCartStock([...lines, { productId: 'b', quantity: 1 }], limits).ok).toBe(false);
  });

  it('rejects duplicate lines that exceed the combined quantity of a partial hold', async () => {
    vi.mocked(getBuyerStock).mockResolvedValue({ a: { held: 1, available: 1 } });
    const basket = [lines[0]!, lines[0]!];
    const limits = await getAvailableForCart('shop', ['a'], 'alice', basket);
    expect(evaluateCartStock(basket, limits).ok).toBe(true);
    expect(evaluateCartStock([...basket, lines[0]!], limits)).toMatchObject({
      ok: false, lines: [{ available: 2 }, { available: 1 }, { available: 0, ok: false }],
    });
  });
});
