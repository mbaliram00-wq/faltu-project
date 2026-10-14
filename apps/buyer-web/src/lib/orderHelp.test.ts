import { describe, expect, it } from 'vitest';
import { canCancelOrder, canRequestReturn, isPostPickup } from './orderHelp';

describe('orderHelp gating', () => {
  it('allows cancel only before pickup, including PACKING', () => {
    for (const s of ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      expect(canCancelOrder(s), s).toBe(true);
    }
  });

  it('blocks cancel from ASSIGNED onward', () => {
    for (const s of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REFUNDED', 'SETTLED']) {
      expect(canCancelOrder(s), s).toBe(false);
    }
  });

  it('flags post-pickup states for the delay note', () => {
    expect(isPostPickup('ASSIGNED')).toBe(true);
    expect(isPostPickup('IN_TRANSIT')).toBe(true);
    expect(isPostPickup('FAILED_DELIVERY')).toBe(true);
    expect(isPostPickup('PACKED')).toBe(false);
    expect(isPostPickup('DELIVERED')).toBe(false);
  });

  it('offers return only while the window is open', () => {
    expect(canRequestReturn('DELIVERED', 60_000)).toBe(true);
    expect(canRequestReturn('DELIVERED', 0)).toBe(false);
    expect(canRequestReturn('DELIVERED')).toBe(false);
    expect(canRequestReturn('IN_TRANSIT', 60_000)).toBe(false);
  });
});
