import { describe, it, expect } from 'vitest';
import { canTransition, isValidStatus } from './state-machine.js';

describe('canTransition', () => {
  const valid: [string, string][] = [
    ['CREATED', 'PENDING_PAYMENT'],
    ['CREATED', 'CANCELLED'],
    ['PENDING_PAYMENT', 'PAYMENT_CONFIRMED'],
    ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED'],
    ['STORE_ACCEPTED', 'PICKING'],
    ['PICKING', 'PACKING'],
    ['PICKING', 'PACKED'],
    ['PACKING', 'PACKED'],
    ['PACKED', 'ASSIGNED'],
    ['ASSIGNED', 'PICKED_UP'],
    ['PICKED_UP', 'IN_TRANSIT'],
    ['IN_TRANSIT', 'DELIVERED'],
    ['IN_TRANSIT', 'FAILED_DELIVERY'],
    ['FAILED_DELIVERY', 'RE_ATTEMPT'],
    ['FAILED_DELIVERY', 'RETURNED'],
    ['RE_ATTEMPT', 'RETURNED'],
    ['RETURNED', 'SETTLEMENT_PENDING'],
    ['SETTLEMENT_PENDING', 'SETTLED'],
    ['CANCELLED', 'REFUNDED'],
    ['REFUNDED', 'SETTLEMENT_PENDING'],
    ['DELIVERED', 'RETURN_REQUESTED'],
    ['RETURN_REQUESTED', 'RETURNED'],
    ['RETURN_REQUESTED', 'REJECTED'],
  ];
  for (const [from, to] of valid) {
    it(`allows ${from} → ${to}`, () => {
      expect(canTransition(from, to)).toBe(true);
    });
  }

  const invalid: [string, string][] = [
    ['CREATED', 'DELIVERED'],
    ['CREATED', 'SETTLED'],
    ['DELIVERED', 'CANCELLED'],
    ['PENDING_PAYMENT', 'PACKED'],
    ['ASSIGNED', 'CANCELLED'],
    ['SETTLED', 'PENDING_PAYMENT'],
  ];
  for (const [from, to] of invalid) {
    it(`rejects ${from} → ${to}`, () => {
      expect(canTransition(from, to)).toBe(false);
    });
  }

  it('rejects unknown status', () => {
    expect(canTransition('UNKNOWN', 'CREATED')).toBe(false);
  });

  it('rejects inherited prototype names without throwing', () => {
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(canTransition(name, 'CREATED')).toBe(false);
      expect(isValidStatus(name)).toBe(false);
    }
  });
});

describe('isValidStatus', () => {
  it('accepts CREATED', () => expect(isValidStatus('CREATED')).toBe(true));
  it('accepts DELIVERED', () => expect(isValidStatus('DELIVERED')).toBe(true));
  it('rejects INVALID', () => expect(isValidStatus('INVALID')).toBe(false));
});
