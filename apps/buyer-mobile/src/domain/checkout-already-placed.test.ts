import { describe, expect, it, vi } from 'vitest';
import { ApiError, getAlreadyPlacedCheckoutOrderId } from '@faltu/api-client';
import { runCheckoutCart } from './checkout';

const committedId = '7e2da941-9563-4e18-a312-d8f9cf07a19f';

describe('already-placed quoted checkout', () => {
  it('preserves server recovery identity and never opens a new payment', async () => {
    const recoveryError = new ApiError(409, 'CONFLICT', 'Checkout was already placed', {
      code: 'CHECKOUT_ALREADY_PLACED',
      orderId: committedId,
    });
    const api = {
      checkoutCart: vi.fn().mockRejectedValue(recoveryError),
      createPaymentCheckout: vi.fn(),
      confirmPayment: vi.fn(),
      openRazorpay: vi.fn(),
      onlineSandboxEnabled: true,
    };
    let caught: unknown;
    try {
      await runCheckoutCart(api as never, {
        quoteId: 'replayed-quote',
        paymentMethod: 'PREPAID',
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
