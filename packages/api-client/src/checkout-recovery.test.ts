import { describe, expect, it } from 'vitest';
import { ApiError, getAlreadyPlacedCheckoutOrderId } from './index.js';

const ORDER_ID = '7e2da941-9563-4e18-a312-d8f9cf07a19f';

describe('committed quoted-checkout recovery', () => {
  it('accepts only a server-confirmed 409 CONFLICT with a valid existing order id', () => {
    const err = new ApiError(409, 'CONFLICT', 'Order already placed', {
      code: 'CHECKOUT_ALREADY_PLACED',
      orderId: ORDER_ID,
    });
    expect(getAlreadyPlacedCheckoutOrderId(err)).toBe(ORDER_ID);
  });

  it('does not infer an order from a network timeout or unrelated 409', () => {
    expect(getAlreadyPlacedCheckoutOrderId(new Error('Network timeout'))).toBeNull();
    expect(getAlreadyPlacedCheckoutOrderId(new ApiError(409, 'CONFLICT', 'Quote changed', {
      code: 'CHECKOUT_QUOTE_CHANGED', orderId: ORDER_ID,
    }))).toBeNull();
    expect(getAlreadyPlacedCheckoutOrderId(new ApiError(400, 'CONFLICT', 'Not committed', {
      code: 'CHECKOUT_ALREADY_PLACED', orderId: ORDER_ID,
    }))).toBeNull();
  });

  it('rejects missing, malformed and untrusted route targets', () => {
    for (const orderId of [undefined, '', '../payments', 'o-1', 1234, null]) {
      expect(getAlreadyPlacedCheckoutOrderId(new ApiError(409, 'CONFLICT', 'Order already placed', {
        code: 'CHECKOUT_ALREADY_PLACED', orderId,
      }))).toBeNull();
    }
    expect(getAlreadyPlacedCheckoutOrderId(new ApiError(409, 'CONFLICT', 'Missing details'))).toBeNull();
    expect(getAlreadyPlacedCheckoutOrderId({ status: 409, code: 'CONFLICT', details: {
      code: 'CHECKOUT_ALREADY_PLACED', orderId: ORDER_ID,
    } })).toBeNull();
  });
});
