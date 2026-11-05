import { describe, expect, it } from 'vitest';
import { refundCaseIdForOrder } from './refund-case.js';

const validCase = {
  id: 'case-1',
  orderId: 'order-1',
  intent: 'refund',
  status: 'OPEN',
};

describe('refundCaseIdForOrder', () => {
  it('accepts an open refund-intent case linked to the exact order', () => {
    expect(refundCaseIdForOrder(validCase, 'order-1')).toBe('case-1');
  });

  it('accepts a resolved refund-intent case for the exact order', () => {
    expect(refundCaseIdForOrder({ ...validCase, status: 'RESOLVED' }, 'order-1')).toBe('case-1');
  });

  it('rejects a case linked to another order', () => {
    expect(refundCaseIdForOrder(validCase, 'order-2')).toBeNull();
  });

  it('rejects cases with a non-refund intent', () => {
    expect(refundCaseIdForOrder({ ...validCase, intent: 'other' }, 'order-1')).toBeNull();
  });

  it('rejects closed cases', () => {
    expect(refundCaseIdForOrder({ ...validCase, status: 'CLOSED' }, 'order-1')).toBeNull();
  });

  it('rejects missing or unlinked cases', () => {
    expect(refundCaseIdForOrder(null, 'order-1')).toBeNull();
    expect(refundCaseIdForOrder({ ...validCase, orderId: null }, 'order-1')).toBeNull();
  });
});
