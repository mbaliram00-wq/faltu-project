import { describe, expect, it } from 'vitest';
import { settleRead } from './read-state';

describe('independent operational reads', () => {
  it('returns successful data as available', async () => {
    await expect(settleRead(async () => ['order-1'])).resolves.toEqual({
      status: 'available',
      data: ['order-1'],
    });
  });

  it('captures an individual failed read without rejecting the batch', async () => {
    const error = new Error('inventory timeout');
    await expect(settleRead(async () => { throw error; })).resolves.toEqual({
      status: 'unavailable',
      error,
    });
  });

  it('allows orders and inventory reads to settle independently', async () => {
    const [orders, inventory] = await Promise.all([
      settleRead(async () => ['order-1']),
      settleRead(async () => { throw new Error('stock unavailable'); }),
    ]);
    expect(orders).toEqual({ status: 'available', data: ['order-1'] });
    expect(inventory.status).toBe('unavailable');
  });
});
