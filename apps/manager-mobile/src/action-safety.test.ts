import { describe, expect, it } from 'vitest';
import { canCancelOrder, managerOrderActionImpact } from './action-safety';

describe('canCancelOrder', () => {
  it('allows only the states supported by the manager-web workflow', () => {
    for (const status of [
      'CREATED',
      'PENDING_PAYMENT',
      'PAYMENT_CONFIRMED',
      'STORE_ACCEPTED',
      'PICKING',
      'PACKED',
    ]) {
      expect(canCancelOrder(status), status).toBe(true);
    }
  });

  it('rejects dispatched, terminal and failed-delivery states', () => {
    for (const status of [
      'ASSIGNED',
      'PICKED_UP',
      'IN_TRANSIT',
      'DELIVERED',
      'FAILED_DELIVERY',
      'CANCELLED',
      'RETURNED',
    ]) {
      expect(canCancelOrder(status), status).toBe(false);
    }
  });

  it('normalizes whitespace and case before checking the state', () => {
    expect(canCancelOrder('  payment_confirmed  ')).toBe(true);
    expect(canCancelOrder(' in_transit ')).toBe(false);
  });
});

describe('managerOrderActionImpact', () => {
  it('explains cancellation and identifies the target order', () => {
    const impact = managerOrderActionImpact('CANCEL_ORDER', 'order-123');
    expect(impact.title).toBe('Cancel order?');
    expect(impact.message).toContain('order-123');
    expect(impact.message).toContain('stock released');
    expect(impact.message).toContain('refund outcome');
    expect(impact.confirmLabel).toBe('Cancel order');
  });

  it('explains return marking and limits it to a confirmed failed delivery', () => {
    const impact = managerOrderActionImpact('MARK_RETURNED', 'order-456');
    expect(impact.title).toBe('Mark returned?');
    expect(impact.message).toContain('order-456');
    expect(impact.message).toContain('RETURNED');
    expect(impact.message).toContain('failed delivery is confirmed');
    expect(impact.confirmLabel).toBe('Mark returned');
  });
});
