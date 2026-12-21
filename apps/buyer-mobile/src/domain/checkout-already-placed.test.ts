// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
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

describe('mobile committed-order recovery wiring', () => {
  it('keeps the buyer-scoped order and quote pointer before routing to tracking', () => {
    const provider = readFileSync(path.join(import.meta.dirname, '../state/CartProvider.tsx'), 'utf8');
    const start = provider.indexOf('const existingOrderId = getAlreadyPlacedCheckoutOrderId(e);');
    const end = provider.indexOf('const rejected = dispatched', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const recovery = provider.slice(start, end);
    expect(recovery).toContain('const knownOrderId = existingOrderId ??');
    expect(recovery).toContain('setPendingOrderId(knownOrderId)');
    expect(recovery).toContain('pendingQuoteIdRef.current = opts.quoteId');
    expect(recovery).toContain('await wait(saveCheckoutPointer(buyerId, knownOrderId, opts.quoteId,');
    expect(recovery).toContain('assertCurrent();');
    expect(recovery).not.toContain('runCheckoutCart(');
    expect(provider).toContain('const existing = await wait(api.getOrder(pendingOrderId));');
  });

  it('routes a validated existing order to tracking without initiating payment', () => {
    const screen = readFileSync(path.join(import.meta.dirname, '../screens/CheckoutScreen.tsx'), 'utf8');
    const start = screen.indexOf('const existingOrderId = getAlreadyPlacedCheckoutOrderId(e);');
    const end = screen.indexOf('if (e instanceof PendingOnlinePaymentError)', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const recovery = screen.slice(start, end);
    expect(recovery).toContain("screen: 'orderTracking', params: { orderId: existingOrderId }");
    expect(recovery).not.toContain('doCheckout(');
    expect(recovery).not.toContain('Linking.openURL(');
  });
});
