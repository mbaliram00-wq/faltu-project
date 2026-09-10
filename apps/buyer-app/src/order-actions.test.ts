import { describe, it, expect } from 'vitest';
import {
  canCancelOrder,
  canReturnOrder,
  canAddItemsToOrder,
  ADD_ITEMS_WINDOW_MS,
} from './order-actions.js';

describe('canCancelOrder', () => {
  it('allows cancel for pre-dispatch statuses', () => {
    for (const s of ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED']) {
      expect(canCancelOrder(s)).toBe(true);
    }
  });

  it('disallows cancel for terminal/transit statuses', () => {
    for (const s of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'RETURNED']) {
      expect(canCancelOrder(s)).toBe(false);
    }
  });
});

describe('canReturnOrder', () => {
  it('allows return only for DELIVERED', () => {
    expect(canReturnOrder('DELIVERED')).toBe(true);
  });

  it('disallows return for other statuses', () => {
    for (const s of ['PICKED_UP', 'IN_TRANSIT', 'CANCELLED', 'RETURNED', 'RETURN_REQUESTED']) {
      expect(canReturnOrder(s)).toBe(false);
    }
  });
});

describe('canAddItemsToOrder', () => {
  const base = new Date('2025-01-01T10:00:00Z').getTime();

  it('allows for PAYMENT_CONFIRMED within window', () => {
    const at = new Date(base + 3 * 60 * 1000).toISOString(); // 3 min after
    expect(canAddItemsToOrder({ status: 'PAYMENT_CONFIRMED' }, at, base + 4 * 60 * 1000)).toBe(true);
  });

  it('allows for STORE_ACCEPTED within window', () => {
    const at = new Date(base + 1 * 60 * 1000).toISOString();
    expect(canAddItemsToOrder({ status: 'STORE_ACCEPTED' }, at, base + 2 * 60 * 1000)).toBe(true);
  });

  it('blocks when outside window', () => {
    const at = new Date(base).toISOString();
    expect(canAddItemsToOrder({ status: 'PAYMENT_CONFIRMED' }, at, base + ADD_ITEMS_WINDOW_MS + 1)).toBe(false);
  });

  it('blocks non-qualifying statuses', () => {
    expect(canAddItemsToOrder({ status: 'PICKING' }, null)).toBe(false);
    expect(canAddItemsToOrder({ status: 'DELIVERED' }, null)).toBe(false);
  });

  it('allows when timestamp unknown', () => {
    expect(canAddItemsToOrder({ status: 'PAYMENT_CONFIRMED' }, null)).toBe(true);
    expect(canAddItemsToOrder({ status: 'STORE_ACCEPTED' }, null)).toBe(true);
  });
});
