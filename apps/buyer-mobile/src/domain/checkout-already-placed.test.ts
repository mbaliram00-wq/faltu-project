import { describe, expect, it, vi } from 'vitest';
import { ApiError, getAlreadyPlacedCheckoutOrderId } from '@faltu/api-client';
import { runCheckoutCart } from './checkout';

const committedId = '7e2da941-9563-4e18-a312-d8f9cf07a19f';

describe('already-placed quoted checkout', () => {
  it.each(['COD', 'PREPAID'] as const)('preserves server recovery identity for %s and never opens a new payment', async (paymentMethod) => {
    const recoveryError = new ApiError(409, 'CONFLICT', 'Checkout was already placed', {
      code: 'CHECKOUT_ALREADY_PLACED',
      orderId: committedId,
    });
    const api = {
      // Explicitly enable the isolated sandbox seam only for the prepaid case.
      onlineSandboxEnabled: paymentMethod === 'PREPAID',
      checkoutCart: vi.fn().mockRejectedValue(recoveryError),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
      openRazorpay: vi.fn(),
    };
    let caught: unknown;
    try {
      await runCheckoutCart(api as never, {
        quoteId: 'replayed-quote',
        paymentMethod,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(recoveryError);
    expect(getAlreadyPlacedCheckoutOrderId(caught)).toBe(committedId);
    expect(api.checkoutCart).toHaveBeenCalledTimes(1);
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.openRazorpay).not.toHaveBeenCalled();
  });
});
