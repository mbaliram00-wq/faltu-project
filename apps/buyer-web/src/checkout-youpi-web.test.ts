// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  sessionStorage.setItem('faltu:cart', JSON.stringify({ storeId: 's1', items: [] }));
  globalThis.fetch = vi.fn(async () => jsonResponse({})) as any;
  await import('./main');
  await new Promise((r) => setTimeout(r, 120));
});

describe('buyer-web payment confirmation polling', () => {
  it('waitForServerPaymentConfirmation returns true once backend reports CONFIRMED', async () => {
    const mod = await import('./main');
    let calls = 0;
    const api = {
      getPayment: vi.fn(async () => {
        calls += 1;
        return calls >= 2 ? { status: 'CONFIRMED' } : { status: 'PENDING' };
      }),
      getOrder: vi.fn(async () => ({ status: 'PAYMENT_CONFIRMED' })),
    };
    const res = await mod.waitForServerPaymentConfirmation(api, 'p-1', 'o-1', { timeoutMs: 2000, intervalMs: 10 });
    expect(res.confirmed).toBe(true);
  });

  it('waitForServerPaymentConfirmation returns false on timeout while pending', async () => {
    const mod = await import('./main');
    const api = {
      getPayment: vi.fn(async () => ({ status: 'PENDING' })),
      getOrder: vi.fn(async () => ({ status: 'PAYMENT_CONFIRMED' })),
    };
    const res = await mod.waitForServerPaymentConfirmation(api, 'p-1', 'o-1', { timeoutMs: 60, intervalMs: 10 });
    expect(res.confirmed).toBe(false);
  });

  it('waitForServerPaymentConfirmation returns false on FAILED', async () => {
    const mod = await import('./main');
    const api = {
      getPayment: vi.fn(async () => ({ status: 'FAILED' })),
      getOrder: vi.fn(async () => ({ status: 'PAYMENT_CONFIRMED' })),
    };
    const res = await mod.waitForServerPaymentConfirmation(api, 'p-1', 'o-1', { timeoutMs: 2000, intervalMs: 10 });
    expect(res.confirmed).toBe(false);
  });
});

describe('buyer-web YouPI hosted redirect guard', () => {
  it('accepts HTTPS URLs and local-only HTTP for sandbox', async () => {
    const { safeYoupiCheckoutUrl } = await import('./main');
    expect(safeYoupiCheckoutUrl('https://checkout.example.com/checkout/session')).toBe(
      'https://checkout.example.com/checkout/session',
    );
    expect(safeYoupiCheckoutUrl('http://127.0.0.1:7000/checkout/local')).toBe(
      'http://127.0.0.1:7000/checkout/local',
    );
  });

  it('rejects insecure external URLs, non-HTTP schemes, credentials and missing links', async () => {
    const { safeYoupiCheckoutUrl } = await import('./main');
    for (const value of [
      'javascript:alert(1)',
      'http://checkout.example.com/order',
      'https://user:password@checkout.example.com/order',
      '',
      null,
    ]) {
      expect(() => safeYoupiCheckoutUrl(value)).toThrow();
    }
  });
});

describe('buyer-web tenders', () => {
  it('maps COD and explicit test prepaid, rejecting unsupported rails', async () => {
    const { resolveCheckoutTender } = await import('./main');
    expect(resolveCheckoutTender('cod')).toBe('COD');
    expect(resolveCheckoutTender('prepaid')).toBe('PREPAID');
    expect(() => resolveCheckoutTender('wallet')).toThrow('Unsupported payment method');
    expect(() => resolveCheckoutTender('upi')).toThrow('Unsupported payment method');
  });
});
