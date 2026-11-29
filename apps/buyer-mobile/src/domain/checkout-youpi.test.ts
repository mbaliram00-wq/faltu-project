import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { PendingOnlinePaymentError, runCheckoutCart, validateYoupiCheckoutUrl } from './checkout';

const orderId = '7e2da941-9563-4e18-a312-d8f9cf07a19f';
const checkout = { quoteId: 'quote-safe-001', paymentMethod: 'PREPAID' as const };
const order = { id: orderId, totalPaisa: 4500, status: 'CREATED', paymentMethod: 'PREPAID' };
const pending = {
  id: 'a65fa9f0-f688-4c85-a805-4d2eb9072ced',
  orderId,
  amountPaisa: 4500,
  provider: 'youpi',
  status: 'PENDING',
  youpiPaymentId: 'youpi-session-123',
  youpi: { paymentId: 'youpi-session-123', checkoutUrl: 'https://checkout.example.test/pay/session' },
};
const deps = () => ({
  onlineSandboxEnabled: true,
  checkoutCart: vi.fn().mockResolvedValue({ order }),
  createPaymentCheckout: vi.fn().mockResolvedValue(pending),
  confirmPayment: vi.fn(),
});

describe('YouPI mobile hosted checkout (non-production test only)', () => {
  it('refuses an omitted or unknown tender before reserving any order', async () => {
    const api = deps();
    await expect(runCheckoutCart(api, { quoteId: 'quote-safe-001' })).rejects.toThrow('explicit payment method');
    await expect(runCheckoutCart(api, { quoteId: 'quote-safe-001', paymentMethod: 'WALLET' as never }))
      .rejects.toThrow('explicit payment method');
    expect(api.checkoutCart).not.toHaveBeenCalled();
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
  });

  it('refuses online tender before creating an order when sandbox is off', async () => {
    const api = { ...deps(), onlineSandboxEnabled: false };
    await expect(runCheckoutCart(api, checkout)).rejects.toThrow('Online payments are unavailable');
    expect(api.checkoutCart).not.toHaveBeenCalled();
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
  });

  it('opens only a correlated server-priced pending test session, never confirms payment', async () => {
    const api = deps();
    const result = await runCheckoutCart(api, checkout);
    expect(result).toEqual({ order, hostedCheckoutUrl: 'https://checkout.example.test/pay/session' });
    expect(api.createPaymentCheckout).toHaveBeenCalledWith(orderId, {
      provider: 'youpi', idempotencyKey: 'checkout_' + orderId,
    });
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('keeps COD working without any online gateway even when sandbox is enabled', async () => {
    const api = deps();
    const result = await runCheckoutCart(api, { ...checkout, paymentMethod: 'COD' });
    expect(result).toEqual({ order });
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong total', { amountPaisa: 4400 }],
    ['wrong order', { orderId: 'one-more-order' }],
    ['wrong provider', { provider: 'mock' }],
    ['already paid claim', { status: 'CONFIRMED' }],
    ['mismatched provider session', { youpiPaymentId: 'another-session' }],
    ['missing checkout', { youpi: undefined }],
    ['unsafe URL', { youpi: { paymentId: 'youpi-session-123', checkoutUrl: 'javascript:alert(1)' } }],
  ])('holds the original order if %s is returned by the gateway', async (_name, patch) => {
    const api = deps();
    api.createPaymentCheckout.mockResolvedValue({ ...pending, ...patch });
    let caught: unknown;
    try { await runCheckoutCart(api, checkout); } catch (err) { caught = err; }
    expect(caught).toBeInstanceOf(PendingOnlinePaymentError);
    expect((caught as PendingOnlinePaymentError).orderId).toBe(orderId);
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it('retains the committed order on provider outage or client abort', async () => {
    const api = deps();
    api.createPaymentCheckout.mockRejectedValue(new Error('provider unavailable'));
    await expect(runCheckoutCart(api, checkout)).rejects.toMatchObject({
      name: 'PendingOnlinePaymentError', orderId,
    });
    const signal = new AbortController();
    signal.abort();
    api.createPaymentCheckout.mockClear();
    await expect(runCheckoutCart(api, checkout, signal.signal)).rejects.toMatchObject({
      name: 'PendingOnlinePaymentError', orderId,
    });
    expect(api.createPaymentCheckout).not.toHaveBeenCalled();
  });
});

describe('YouPI hosted URL trust boundary', () => {
  it('only allows HTTPS or sandbox loopback HTTP', () => {
    expect(validateYoupiCheckoutUrl('https://payments.example.test/checkout', true)).toBe('https://payments.example.test/checkout');
    expect(validateYoupiCheckoutUrl('http://localhost:3000/checkout', true)).toBe('http://localhost:3000/checkout');
    expect(() => validateYoupiCheckoutUrl('http://localhost:3000/checkout', false)).toThrow();
  });
  it.each([
    'javascript:alert(1)',
    'http://external.example.test/pay',
    'https://user:password@payments.example.test/pay',
    'https://payments.example.test/pay#token',
    '',
  ])('refuses unsafe URL %s', (url) => {
    expect(() => validateYoupiCheckoutUrl(url, true)).toThrow();
  });
});


describe('payment selection source safeguards', () => {
  it('requires an explicit UPI choice and invalidates the quote when tender changes', async () => {
    const { readFileSync } = await import('node:fs');
    const screen = readFileSync(path.join(import.meta.dirname, '../screens/CheckoutScreen.tsx'), 'utf8');
    expect(screen).toContain("useState<(typeof METHODS)[number]>('COD')");
    expect(screen).toContain('quotedTender.current !== method');
    expect(screen).toContain('quoteRequestId.current += 1;');
    expect(screen).toContain("method === 'UPI' && (!__DEV__ || !upiAvailable");
    expect(screen).toContain('if (inFlight.current || disabled || selected) return;');
    expect(screen).not.toContain('PAY_METHOD_KEY');
  });
});
