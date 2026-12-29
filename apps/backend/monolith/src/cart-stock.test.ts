import { beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('rejects a mixed-source quote when the reservation cannot commit one whole basket', async () => {
    vi.mocked(getBuyerStock).mockResolvedValue({ a: { held: 1, available: 0 }, b: { held: 0, available: 1 } });
    await expect(getAvailableForCart('shop', ['a', 'b'], 'alice', lines))
      .rejects.toMatchObject({ statusCode: 409, details: { code: 'CART_INSUFFICIENT_STOCK' } });
  });

  it('aggregates duplicate SKUs before checking a partial hold', async () => {
    vi.mocked(getBuyerStock).mockResolvedValue({ a: { held: 1, available: 1 } });
    await expect(getAvailableForCart('shop', ['a'], 'alice', [lines[0]!, lines[0]!]))
      .rejects.toMatchObject({ statusCode: 409, details: { code: 'CART_INSUFFICIENT_STOCK' } });
  });
});
