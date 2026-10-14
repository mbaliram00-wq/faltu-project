import { describe, expect, it } from 'vitest';
import { canCancelOrder, helpActions } from './orderHelp';

describe('helpActions', () => {
  it('offers cancel before pickup, including PACKING', () => {
    for (const s of ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      expect(helpActions(s), s).toEqual(['track', 'cancel', 'refundStatus', 'openCase']);
      expect(canCancelOrder(s), s).toBe(true);
    }
  });

  it('never offers cancel after pickup', () => {
    for (const s of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'FAILED_DELIVERY', 'RE_ATTEMPT']) {
      expect(helpActions(s), s).toEqual(['track', 'delay', 'refundStatus', 'openCase']);
      expect(canCancelOrder(s), s).toBe(false);
    }
  });

  it('offers item problem only while the return window is open', () => {
    expect(helpActions('DELIVERED', 60_000)).toEqual(['track', 'itemProblem', 'refundStatus', 'openCase']);
    expect(helpActions('DELIVERED', 0)).toEqual(['track', 'refundStatus', 'openCase']);
    expect(helpActions('DELIVERED')).toEqual(['track', 'refundStatus', 'openCase']);
  });

  it('keeps refund status for settled and cancelled orders', () => {
    for (const s of ['CANCELLED', 'REFUNDED', 'RETURNED', 'REJECTED', 'SETTLED', 'RETURN_REQUESTED']) {
      expect(helpActions(s), s).toEqual(['track', 'refundStatus', 'openCase']);
      expect(canCancelOrder(s), s).toBe(false);
    }
  });

  it('falls back to read-only actions on unknown status', () => {
    expect(helpActions('SOMETHING_NEW')).toEqual(['track', 'refundStatus', 'openCase']);
    expect(canCancelOrder('SOMETHING_NEW')).toBe(false);
  });
});
