/**
 * apiClient integration tests — verifies singleton lifecycle and init/get pattern.
 */
import { describe, it, expect, vi } from 'vitest';
import { initApiClient, getApiClient } from './apiClient';

describe('apiClient singleton', () => {
  it('initApiClient sets the singleton', () => {
    initApiClient(() => 'test-token');
    const client = getApiClient();
    expect(client).toBeDefined();
  });

  it('getApiClient returns same instance across calls', () => {
    const a = getApiClient();
    const b = getApiClient();
    expect(a).toBe(b);
  });

  it('client has core API methods', () => {
    const client = getApiClient();
    // Core buyer-facing methods that the mobile app uses
    const coreMethods = [
      'me', 'searchCatalog', 'listStores', 'listCities',
      'addCartItem', 'setCartItemQuantity', 'removeCartItem', 'clearCart',
      'quoteCartCheckout', 'checkoutCart', 'createPaymentCheckout', 'confirmPayment',
      'listOrders', 'getOrder', 'getOrderTimeline',
      'listFavorites', 'addFavorite', 'removeFavorite',
      'getHomeFeed', 'reorderCart',
      'listSessions', 'revokeSession', 'listCredentials', 'deleteCredential',
    ];
    for (const m of coreMethods) {
      expect(typeof (client as any)[m]).toBe('function');
    }
  });
});
