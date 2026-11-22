import { describe, expect, it } from 'vitest';
import { selectRecentDeliveredFoodOrders } from './foodHome';

describe('selectRecentDeliveredFoodOrders', () => {
  const stores = [
    { id: 'restaurant-a', cuisine: 'North Indian' },
    { id: 'restaurant-b', cuisine: 'Bihari' },
    { id: 'dark-store', cuisine: null },
    { id: 'blank-cuisine', cuisine: '   ' },
  ];

  it('keeps only completed orders from known restaurant stores with items', () => {
    const orders = [
      { id: 'food-new', storeId: 'restaurant-a', status: 'DELIVERED', items: [{ productId: '1' }] },
      { id: 'grocery', storeId: 'dark-store', status: 'DELIVERED', items: [{ productId: '2' }] },
      { id: 'active', storeId: 'restaurant-a', status: 'PICKING', items: [{ productId: '3' }] },
      { id: 'unknown-store', storeId: 'old-store', status: 'DELIVERED', items: [{ productId: '4' }] },
      { id: 'empty', storeId: 'restaurant-a', status: 'DELIVERED', items: [] },
      { id: 'settled', storeId: 'restaurant-b', status: 'SETTLED', items: [{ productId: '5' }] },
      { id: 'returned', storeId: 'restaurant-b', status: 'RETURNED', items: [{ productId: '6' }] },
      { id: 'nested', store: { id: 'restaurant-b' }, status: 'settlement_pending', items: [{ productId: '7' }] },
    ];

    expect(selectRecentDeliveredFoodOrders(orders, stores).map((order) => order.id)).toEqual([
      'food-new',
      'settled',
      'nested',
    ]);
  });

  it('excludes outlets known to be outside the selected delivery area', () => {
    const orders = [
      { id: 'covered', storeId: 'restaurant-a', status: 'DELIVERED', items: [{ productId: '1' }] },
      { id: 'outside', storeId: 'restaurant-b', status: 'DELIVERED', items: [{ productId: '2' }] },
    ];

    expect(selectRecentDeliveredFoodOrders(orders, stores, ['restaurant-a']).map((order) => order.id)).toEqual([
      'covered',
    ]);
    // A null coverage list means the backend only supplied city-level scope;
    // it is not evidence that one restaurant is out of range.
    expect(selectRecentDeliveredFoodOrders(orders, stores, null).map((order) => order.id)).toEqual([
      'covered',
      'outside',
    ]);
  });

  it('preserves server order and respects a bounded limit', () => {
    const orders = Array.from({ length: 8 }, (_, index) => ({
      id: String(index + 1),
      storeId: 'restaurant-a',
      status: 'DELIVERED',
      items: [{ productId: String(index + 1) }],
    }));

    expect(selectRecentDeliveredFoodOrders(orders, stores, null, 3).map((order) => order.id)).toEqual([
      '1', '2', '3',
    ]);
    expect(selectRecentDeliveredFoodOrders(orders, stores, null, 0)).toEqual([]);
    expect(selectRecentDeliveredFoodOrders(orders, stores, null, 99)).toHaveLength(8);
  });

  it('returns no recommendations when order history or restaurant metadata is missing', () => {
    expect(selectRecentDeliveredFoodOrders([], stores)).toEqual([]);
    expect(selectRecentDeliveredFoodOrders([
      { id: 'one', storeId: 'restaurant-a', status: 'DELIVERED', items: [{ productId: '1' }] },
    ], [])).toEqual([]);
  });
});
