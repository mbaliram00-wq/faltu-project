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

describe('buyer-web Razorpay web seam', () => {
  it('loadRazorpayCheckoutScript resolves immediately when Razorpay is present', async () => {
    (window as any).Razorpay = function () {};
    const mod = await import('./main');
    await expect(mod.loadRazorpayCheckoutScript()).resolves.toBeUndefined();
    delete (window as any).Razorpay;
  });

  it('loadRazorpayCheckoutScript rejects when the script fails to load', async () => {
    delete (window as any).Razorpay;
    const origCreate = document.createElement.bind(document);
    const spy = vi.spyOn(document, 'createElement').mockImplementation((tag: any) => {
      const el: any = origCreate(tag);
      if (tag === 'script') {
        setTimeout(() => { if (typeof el.onerror === 'function') el.onerror(new Event('error')); }, 0);
      }
      return el;
    });
    const mod = await import('./main');
    await expect(mod.loadRazorpayCheckoutScript()).rejects.toThrow(/failed to load/i);
    spy.mockRestore();
    // clean any script tags
    document.querySelectorAll('script[data-razorpay-checkout]').forEach((n) => n.remove());
  });

  it('openRazorpayWebCheckout resolves with provider identifiers on success', async () => {
    class FakeRazorpay {
      opts: any;
      constructor(opts: any) { this.opts = opts; }
      open() {
        setTimeout(() => this.opts.handler({
          razorpay_payment_id: 'pay_1',
          razorpay_order_id: 'order_1',
          razorpay_signature: 'sig_1',
        }), 0);
      }
    }
    (window as any).Razorpay = FakeRazorpay;
    const mod = await import('./main');
    const res = await mod.openRazorpayWebCheckout({ key: 'k', amount: 1000, order_id: 'order_1' });
    expect(res).toEqual({ razorpay_payment_id: 'pay_1', razorpay_order_id: 'order_1', razorpay_signature: 'sig_1' });
    delete (window as any).Razorpay;
  });

  it('openRazorpayWebCheckout rejects when the buyer closes checkout', async () => {
    class FakeRazorpay {
      opts: any;
      constructor(opts: any) { this.opts = opts; }
      open() {
        setTimeout(() => this.opts.modal.ondismiss(), 0);
      }
    }
    (window as any).Razorpay = FakeRazorpay;
    const mod = await import('./main');
    await expect(mod.openRazorpayWebCheckout({ key: 'k', amount: 1000, order_id: 'order_1' })).rejects.toThrow(/cancel/i);
    delete (window as any).Razorpay;
  });

  it('openRazorpayWebCheckout rejects when SDK initialization throws', async () => {
    (window as any).Razorpay = function () { throw new Error('init failed'); };
    const mod = await import('./main');
    await expect(mod.openRazorpayWebCheckout({ key: 'k', amount: 1000, order_id: 'order_1' })).rejects.toThrow(/init failed/i);
    delete (window as any).Razorpay;
  });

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
