// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('manager-web boot', () => {
  it('renders the Faltu Manager shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('Faltu Manager');
    expect(html.length).toBeGreaterThan(100);
  });
});

describe('manager inventory restocks', () => {
  it('coalesces concurrent clicks and retries a lost response without adding stock twice', async ({ onTestFinished }) => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.doMock('@faltu/utils/ws', () => ({ connectOpsSocket: () => ({ close: () => {} }) }));
    onTestFinished(() => {
      vi.doUnmock('@faltu/utils/ws');
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    document.body.innerHTML = '<div id="app"></div>';
    const level = { storeId: 'store-a', productId: 'milk', available: 4, reserved: 0 };
    let activeStore = level.storeId;
    let failStockRead = false;
    let failedSwitch = false;
    const keys: (string | null)[] = [];
    let release!: () => void;
    const inFlight = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === '/auth/refresh') return Response.json({ token: 'manager-session' });
      if (path === '/me') return Response.json({ sub: 'manager-a', role: 'manager', storeId: activeStore });
      if (path === '/stores/store-a/products') return Response.json([{ id: level.productId, name: 'Milk' }]);
      if (path === '/stores/store-b/products') {
        failedSwitch = true;
        throw new TypeError('Store B temporarily unavailable');
      }
      if (path === '/inventory/store-a') {
        if (failStockRead) throw new TypeError('Cannot refresh stock');
        return Response.json([level]);
      }
      if (path === '/inventory/store-a/milk/restock' && init?.method === 'POST') {
        const key = new Headers(init.headers).get('Idempotency-Key');
        if (!key || !keys.includes(key)) level.available += JSON.parse(String(init.body)).quantity;
        keys.push(key);
        if (keys.length === 1) {
          await inFlight;
          throw new TypeError('Response lost after commit');
        }
        if (keys.length === 2) return new Response(null, { status: 204 });
        if (keys.length === 3) failStockRead = true;
        return Response.json(level);
      }
      return Response.json([]);
    });
    await import('./main');
    await vi.waitFor(() => expect(document.querySelector('#app')?.textContent).toContain('store-a'));
    document.querySelector<HTMLButtonElement>('[data-tab="stock"]')!.click();
    const restock = () => document.querySelector<HTMLButtonElement>('[data-restock="milk"]')!;
    const button = restock();
    button.click();
    button.click();
    try {
      await vi.waitFor(() => expect(keys).toHaveLength(1));
    } finally {
      release();
    }
    const status = () => document.querySelector('.status')?.textContent;
    for (const count of [1, 2]) {
      await vi.waitFor(() => {
        expect(keys).toHaveLength(count);
        expect(status()).toBeTruthy();
        expect(status()).not.toContain('Restocked');
        expect(restock().disabled).toBe(false);
      });
      restock().click();
    }
    await vi.waitFor(() => expect(status()).toMatch(/restocked.*refresh/i));
    expect(keys[0]).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(keys).toEqual([keys[0], keys[0], keys[0]]);
    expect(level.available).toBe(14);

    failStockRead = false;
    const reload = () => document.querySelector<HTMLButtonElement>('#reload')!.click();
    reload();
    await vi.waitFor(() => {
      expect(status()).toContain('Reloaded');
      expect(restock().disabled).toBe(false);
    });
    restock().click();
    await vi.waitFor(() => expect(status()).toContain('Restocked'));
    expect(keys).toHaveLength(4);
    expect(keys[3]).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(keys[3]).not.toEqual(keys[0]);
    expect(level.available).toBe(24);

    activeStore = 'store-b';
    reload();
    await vi.waitFor(() => {
      expect(failedSwitch).toBe(true);
      expect(document.querySelector('#app')?.textContent).toContain('store-b');
      expect(document.querySelector('[data-restock]')).toBeNull();
    });
  });
});
