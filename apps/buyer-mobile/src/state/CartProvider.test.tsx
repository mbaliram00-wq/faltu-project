/**
 * CartProvider structural tests — verifies type exports and constants.
 * Rendering tests (full hook integration) require @testing-library/react-native.
 */
import { describe, it, expect } from 'vitest';
import type { CheckoutPhase, CheckoutState, CartContextValue } from './CartProvider';

describe('CartProvider type exports', () => {
  it('CheckoutPhase is a string union', () => {
    const phases: CheckoutPhase[] = [
      'IDLE',
      'CHECKING_OUT',
      'PAYMENT_PENDING',
      'CONFIRMING',
      'SUCCESS',
      'FAILED',
      'UNKNOWN',
    ];
    expect(phases).toHaveLength(7);
  });

  it('CheckoutState includes all required fields', () => {
    const idle: CheckoutState = { phase: 'IDLE', orderId: null, error: null };
    expect(idle.phase).toBe('IDLE');
    expect(idle.orderId).toBeNull();
    expect(idle.error).toBeNull();

    const success: CheckoutState = { phase: 'SUCCESS', orderId: 'oid1', error: null };
    expect(success.orderId).toBe('oid1');

    const failed: CheckoutState = { phase: 'FAILED', orderId: null, error: 'reason' };
    expect(failed.error).toBe('reason');

    const unknown: CheckoutState = { phase: 'UNKNOWN', orderId: null, error: 'network timeout' };
    expect(unknown.phase).toBe('UNKNOWN');
  });

  it('CartContextValue includes all required fields', () => {
    const ctx: CartContextValue = {
      cart: null,
      cartCount: 0,
      cartItems: {},
      cartSubtotalPaisa: 0,
      pendingOrderId: null,
      loadError: '',
      hydrated: true,
      loading: false,
      checkoutState: { phase: 'IDLE', orderId: null, error: null },
      loadCart: async () => {},
      addToCart: async () => {},
      setQty: async () => {},
      adjustQty: async () => {},
      removeFromCart: async () => {},
      clearCart: async () => {},
      reorder: async () => {},
      checkout: async () => { throw new Error('not implemented'); },
    };
    expect(typeof ctx.loadCart).toBe('function');
    expect(typeof ctx.checkout).toBe('function');
  });
});
