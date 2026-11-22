import { describe, expect, it } from 'vitest';
import { canConfirmReceipt, type ReceivableRequest } from './replenishment-guards';

const request: ReceivableRequest = {
  id: 'request-1', storeId: 'store-a', status: 'OPEN', remainingQuantity: 5,
  pendingReceipts: [{ id: 'receipt-previous', quantity: 8 }],
};

describe('supplier physical receipt UI gate', () => {
  it('permits a new positive integer receipt within the authoritative remaining quantity', () => {
    expect(canConfirmReceipt(request, 'store-a', 5)).toBe(true);
    expect(canConfirmReceipt(request, 'store-a', 1)).toBe(true);
  });

  it('denies cross-store, absent and closed requests', () => {
    expect(canConfirmReceipt(request, 'store-b', 1)).toBe(false);
    expect(canConfirmReceipt(undefined, 'store-a', 1)).toBe(false);
    expect(canConfirmReceipt({ ...request, status: 'RECEIVED' }, 'store-a', 1)).toBe(false);
    expect(canConfirmReceipt(request, '', 1)).toBe(false);
  });

  it('denies invalid and over-remaining quantities', () => {
    for (const quantity of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 6]) {
      expect(canConfirmReceipt(request, 'store-a', quantity)).toBe(false);
    }
  });

  it('allows an exact pending retry even when its quantity exceeds remaining, never a changed retry', () => {
    expect(canConfirmReceipt(request, 'store-a', 8, 'receipt-previous')).toBe(true);
    expect(canConfirmReceipt(request, 'store-a', 7, 'receipt-previous')).toBe(false);
    expect(canConfirmReceipt(request, 'store-a', 8, 'unknown-id')).toBe(false);
    expect(canConfirmReceipt(request, 'store-b', 8, 'receipt-previous')).toBe(false);
  });
});
