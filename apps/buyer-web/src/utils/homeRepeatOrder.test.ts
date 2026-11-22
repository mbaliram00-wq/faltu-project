import { describe, expect, it } from 'vitest';
import type { Order, Store } from '@faltu/api-client';
import { selectHomeRepeatOrder } from './homeRepeatOrder';

const stores: Store[] = [
  { id: 'restaurant', name: 'Bihari Kitchen', cuisine: 'Bihari' },
  { id: 'grocery', name: 'Local Mart', cuisine: null },
  { id: 'unknown', name: 'Unclassified outlet' },
];

function makeOrder(id: string, storeId: string, status: string, items = [{ productId: 'item', quantity: 1 }]): Order {
  return {
    id,
    userId: 'buyer',
    storeId,
    status,
    totalPaisa: 12500,
    items,
  };
}

describe('selectHomeRepeatOrder', () => {
  it('selects the newest completed restaurant order in Food mode only', () => {
    const orders = [
      makeOrder('active-food', 'restaurant', 'PICKING'),
      makeOrder('latest-grocery', 'grocery', 'DELIVERED'),
      makeOrder('completed-food', 'restaurant', 'DELIVERED'),
      makeOrder('older-food', 'restaurant', 'SETTLED'),
    ];

    expect(selectHomeRepeatOrder(orders, stores, 'restaurants')?.id).toBe('completed-food');
  });

  it('selects completed grocery orders only when the store explicitly has null cuisine', () => {
    const orders = [
      makeOrder('unknown-classification', 'unknown', 'DELIVERED'),
      makeOrder('food', 'restaurant', 'DELIVERED'),
      makeOrder('grocery', 'grocery', 'SETTLEMENT_PENDING'),
    ];

    expect(selectHomeRepeatOrder(orders, stores, 'grocery')?.id).toBe('grocery');
  });

  it('skips active, empty, unknown-store and unknown-status orders', () => {
    const orders = [
      makeOrder('active', 'grocery', 'PICKING'),
      makeOrder('empty', 'grocery', 'DELIVERED', []),
      makeOrder('missing-store', 'not-loaded', 'DELIVERED'),
      makeOrder('unknown-status', 'grocery', 'COMPLETED'),
    ];

    expect(selectHomeRepeatOrder(orders, stores, 'grocery')).toBeNull();
  });

  it('returns no repeat order without reliable store metadata', () => {
    expect(selectHomeRepeatOrder(
      [makeOrder('old', 'unknown', 'DELIVERED')],
      [],
      'restaurants',
    )).toBeNull();
  });
});
