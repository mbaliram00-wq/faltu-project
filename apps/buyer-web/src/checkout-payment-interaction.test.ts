// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Interaction-level regression for buyer-web checkout tender selection (F1).
 *
 * Drives the real vanilla checkout action (`placeOrder` -> `checkoutCartAndPay`)
 * through the shared state bridge, with a fetch stub at the API boundary, so the
 * selected radio value is observed on the actual `/cart/quote` request body.
 */
const requests: { url: string; method: string; body: any }[] = [];

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeFetchStub(failQuote = false) {
  return vi.fn(async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? input);
    const method = (init?.method || 'GET').toUpperCase();
    let parsed: any = null;
    if (init?.body) {
      try { parsed = JSON.parse(init.body); } catch { parsed = init.body; }
    }
    requests.push({ url, method, body: parsed });

    if (url.includes('/health')) return jsonResponse({ ok: true });
    if (url.includes('/payments/methods')) return jsonResponse({ cod: true, upi: { available: true, provider: 'youpi', mode: 'sandbox' } });
    // A saved primary pin is required before checkout can quote; the app boot
    // loads it, so every flow test starts from the same valid-address state.
    const savedAddress = { id: 'addr-1', lat: 25.61, lng: 85.14, citySlug: 'patna', label: 'Home — Buddha Marg' };
    if (url.includes('/cart/pins/') && method === 'POST') return jsonResponse({ pin: savedAddress });
    if (url.includes('/cart/pins')) return jsonResponse({ items: [savedAddress] });
    if (url.includes('/cart/pin')) return jsonResponse({ lat: savedAddress.lat, lng: savedAddress.lng, citySlug: savedAddress.citySlug });
    if (/(^|\/)stores(\?|$)/.test(url)) return jsonResponse([]);
    if (url.includes('/auth/session') || url.includes('/auth/refresh') || url.includes('/auth/logout')) return jsonResponse({});
    if (url.includes('/notifications') && !url.includes('unread-count') && method === 'GET') return jsonResponse([]);
    if (url.includes('/notifications/unread-count')) return jsonResponse({ unread: 0 });
    if (url.includes('/orders') && !url.match(/\/orders\/[^/]+$/) && method === 'GET') return jsonResponse([]);
    if (url.includes('/cart') && method === 'GET' && !url.includes('/cart/')) return jsonResponse({ storeId: 's1', items: [] });
    if (url.includes('/cart/quote')) {
      if (failQuote) return jsonResponse({ error: { code: 'QUOTE_FAILED', message: 'quote failed' } }, 500);
      return jsonResponse({ quoteId: 'q-1', expiresAt: new Date(Date.now() + 120000).toISOString(), storeId: 's1', pricing: { totalPaisa: 1000, lines: [{ productId: 'p1', lineTotalPaisa: 1000 }] } });
    }
    if (url.includes('/cart/checkout')) {
      return jsonResponse({ order: { id: 'o-1', status: 'PLACED', totalPaisa: 1000 }, cart: { storeId: 's1', items: [] }, pricing: {} });
    }
    if (url.includes('/payments/checkout')) {
      return jsonResponse({ payment: { id: 'p-1', amountPaisa: 1000 }, replayed: false });
    }
    if (/\/payments\/[^/]+\/confirm/.test(url)) {
      return jsonResponse({ id: 'p-1', amountPaisa: 1000 });
    }
    if (/\/orders\/[^/]+$/.test(url)) {
      return jsonResponse({ id: 'o-1', status: 'PLACED', totalPaisa: 1000 });
    }
    return jsonResponse({});
  });
}

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  sessionStorage.setItem('faltu:cart', JSON.stringify({ storeId: 's1', items: [{ productId: 'p1', quantity: 1 }] }));
  globalThis.fetch = makeFetchStub() as any;
  await import('./main');
  // Establish a session + saved delivery address once; checkout's address gate
  // requires a selected saved pin before it will quote, so every tender
  // interaction test boots from the same authenticated state.
  const storeMod = await import('./state/store');
  await storeMod.getState().devLogin?.();
  await new Promise((r) => setTimeout(r, 120));
});

describe('buyer-web checkout tender interaction', () => {
  it('COD selection -> outgoing quote request carries paymentMethod: COD', async () => {
    const storeMod = await import('./state/store');
    const state = storeMod.getState();
    state.setCheckoutPaymentMethod?.('cod');
    requests.length = 0;
    await state.placeOrder?.();
    const quote = requests.find((r) => r.url.includes('/cart/quote') && r.method === 'POST');
    expect(quote).toBeTruthy();
    expect(quote!.body.paymentMethod).toBe('COD');
  });

  it('Pay Online selection -> outgoing quote request carries paymentMethod: PREPAID', async () => {
    const storeMod = await import('./state/store');
    const state = storeMod.getState();
    state.setCheckoutPaymentMethod?.('prepaid');
    requests.length = 0;
    await state.placeOrder?.();
    const quote = requests.find((r) => r.url.includes('/cart/quote') && r.method === 'POST');
    expect(quote).toBeTruthy();
    expect(quote!.body.paymentMethod).toBe('PREPAID');
  });

  it('default selection (cod) is valid and transmits COD', async () => {
    const { resolveCheckoutTender } = await import('./main');
    // module default is 'cod'
    expect(resolveCheckoutTender('cod')).toBe('COD');
    const storeMod = await import('./state/store');
    const state = storeMod.getState();
    state.setCheckoutPaymentMethod?.('cod');
    requests.length = 0;
    await state.placeOrder?.();
    const quote = requests.find((r) => r.url.includes('/cart/quote') && r.method === 'POST');
    expect(quote!.body.paymentMethod).toBe('COD');
  });

  it('changing method invalidates the previous quote and requests a new one with the new method', async () => {
    const storeMod = await import('./state/store');
    const state = storeMod.getState();
    state.setCheckoutPaymentMethod?.('cod');
    requests.length = 0;
    await state.placeOrder?.(); // first quote (COD) if not cached
    const firstQuotes = requests.filter((r) => r.url.includes('/cart/quote') && r.method === 'POST');
    if (firstQuotes.length > 0) {
      expect(firstQuotes[0].body.paymentMethod).toBe('COD');
    }

    state.setCheckoutPaymentMethod?.('prepaid');
    requests.length = 0;
    await state.placeOrder?.(); // cached quote invalidated by request-key mismatch -> new quote
    const secondQuotes = requests.filter((r) => r.url.includes('/cart/quote') && r.method === 'POST');
    expect(secondQuotes.length).toBe(1);
    expect(secondQuotes[0].body.paymentMethod).toBe('PREPAID');
  });

  it('unsupported rails fail closed (no quote request escapes)', async () => {
    const { resolveCheckoutTender } = await import('./main');
    for (const v of ['upi', 'wallet', 'card', 'UPI', '']) {
      expect(() => resolveCheckoutTender(v)).toThrow();
    }
  });

  it('failed quote request allows a safe retry afterwards', async () => {
    // Replace fetch with a failing variant, then restore success.
    const failing = makeFetchStub(true);
    const original = globalThis.fetch;
    globalThis.fetch = failing as any;
    const storeMod = await import('./state/store');
    const state = storeMod.getState();
    state.setCheckoutPaymentMethod?.('cod');
    // trigger a placeOrder that fails at quote time
    await state.placeOrder?.();
    // restore success stub
    globalThis.fetch = makeFetchStub() as any;
    requests.length = 0;
    await state.placeOrder?.();
    const quote = requests.find((r) => r.url.includes('/cart/quote') && r.method === 'POST');
    expect(quote).toBeTruthy();
    expect(quote!.body.paymentMethod).toBe('COD');
  });

  it('repeated submission while in-flight does not create duplicate orders', async () => {
    const storeMod = await import('./state/store');
    const state = storeMod.getState();
    state.setCheckoutPaymentMethod?.('cod');
    requests.length = 0;
    const p1 = state.placeOrder?.();
    const p2 = state.placeOrder?.(); // should bail out on checkoutInFlight
    await Promise.all([p1, p2]);
    const quotes = requests.filter((r) => r.url.includes('/cart/quote') && r.method === 'POST');
    expect(quotes.length).toBe(1);
  });
});


describe('YouPI hosted checkout session binding', () => {
  it('accepts only a correlated pending UPI session', async () => {
    const { boundYoupiCheckoutUrl } = await import('./main');
    const order = { id: 'o-1', totalPaisa: 1000 };
    const payment = { id: 'p-1', orderId: 'o-1', amountPaisa: 1000, provider: 'youpi',
      status: 'PENDING', youpiPaymentId: 'session-1',
      youpi: { paymentId: 'session-1', checkoutUrl: 'https://checkout.invalid/session-1' } };
    expect(boundYoupiCheckoutUrl(payment, order)).toBe(payment.youpi.checkoutUrl);
    for (const bad of [
      { ...payment, orderId: 'other' },
      { ...payment, amountPaisa: 1001 },
      { ...payment, status: 'CONFIRMED' },
      { ...payment, provider: 'razorpay' },
      { ...payment, youpiPaymentId: 'other' },
      { ...payment, youpi: { ...payment.youpi, checkoutUrl: 'javascript:alert(1)' } },
    ]) expect(() => boundYoupiCheckoutUrl(bad, order)).toThrow();
  });
});


import { readFileSync } from 'node:fs';
function readProjectFile(relativePath: string): string {
  for (const candidate of [relativePath, `apps/buyer-web/${relativePath}`]) {
    try { return readFileSync(candidate, 'utf8'); } catch {}
  }
  return '';
}

const paymentSource = readProjectFile('src/main.ts');
const paymentCss = readProjectFile('src/style.css');

describe('payment tender UI safety', () => {
  it('blocks payment changes while submitting and invalidates the previous quote', () => {
    const start = paymentSource.indexOf('function selectCheckoutPaymentMethod(');
    const end = paymentSource.indexOf('function isValidSavedDeliveryPin(', start);
    const selection = paymentSource.slice(start, end);
    expect(selection).toContain('if (checkoutInFlight');
    expect(selection).toContain('!youpiUpiAvailable || paymentMethodsChecking');
    expect(selection).toContain('import.meta.env.PROD');
    const startCheckout = paymentSource.slice(
      paymentSource.indexOf('startCheckout: () => {'),
      paymentSource.indexOf('selectStore: async', paymentSource.indexOf('startCheckout: () => {')),
    );
    expect(startCheckout).toContain("checkoutPaymentMethod = 'cod'");
    expect(startCheckout).toContain('activeCheckoutQuote = null');
    expect(startCheckout).toContain('invalidateCartTotalsCache()');
    expect(selection).toContain('activeCheckoutQuote = null');
    expect(selection).toContain('invalidateCartTotalsCache()');
    expect(paymentCss).toContain('.checkout-payment-option input { display: block;');
    expect(paymentCss).toContain('.checkout-payment-option:focus-within');
  });
});
