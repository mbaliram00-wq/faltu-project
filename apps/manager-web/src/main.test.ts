// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import type { OpsSocketOpts } from '@faltu/utils/ws';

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
  let socket: OpsSocketOpts;
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.doMock('@faltu/utils/ws', () => ({
      connectOpsSocket: (options: OpsSocketOpts) => {
        socket = options;
        return { close: () => {} };
      },
    }));
    document.body.innerHTML = '<div id="app"></div>';
    return () => {
      vi.doUnmock('@faltu/utils/ws');
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });

  const status = () => document.querySelector('.status')?.textContent;
  const restock = () => document.querySelector<HTMLButtonElement>('[data-restock="milk"]')!;
  const reload = () => document.querySelector<HTMLButtonElement>('#reload')!.click();
  async function openStock() {
    await import('./main');
    await vi.waitFor(() => expect(document.querySelector('#app')?.textContent).toContain('store-a'));
    document.querySelector<HTMLButtonElement>('[data-tab="stock"]')!.click();
    await vi.waitFor(() => expect(restock()?.disabled).toBe(false));
  }

  it('coalesces concurrent clicks and retries a lost response without adding stock twice', async () => {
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
    await openStock();
    const button = restock();
    button.click();
    button.click();
    try {
      await vi.waitFor(() => expect(keys).toHaveLength(1));
    } finally {
      release();
    }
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

  async function startStock(loseFirstReply: boolean) {
    const level = { storeId: 'store-a', productId: 'milk', available: 4, reserved: 0 };
    const me = vi.fn(async () => Response.json({ sub: 'manager-a', role: 'manager', storeId: level.storeId }));
    const inventory = vi.fn(async () => Response.json([level]));
    const keys: (string | null)[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === '/auth/refresh') return Response.json({ token: 'manager-session' });
      if (path === '/me') return me();
      if (path === '/stores/store-a/products') return Response.json([{ id: level.productId, name: 'Milk' }]);
      if (path === '/inventory/store-a') return inventory();
      if (path.endsWith('/restock') && init?.method === 'POST') {
        const key = new Headers(init.headers).get('Idempotency-Key');
        if (!key || !keys.includes(key)) level.available += JSON.parse(String(init.body)).quantity;
        keys.push(key);
        if (loseFirstReply && keys.length === 1) throw new TypeError('Response lost after commit');
        return Response.json(level);
      }
      return Response.json([]);
    });
    await openStock();
    me.mockClear();
    inventory.mockClear();
    if (loseFirstReply) {
      restock().click();
      await vi.waitFor(() => expect(status()).toMatch(/restock unconfirmed/i));
      expect(keys[0]).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    }
    return { level, keys, me, inventory };
  }

  it('blocks stale retries while Reload checks a new manager for the same store', async () => {
    const { level, keys, me } = await startStock(true);
    const previous = restock();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    me.mockImplementation(async () => {
      await pending;
      return Response.json({ sub: 'manager-b', role: 'manager', storeId: level.storeId });
    });
    reload();
    try {
      await vi.waitFor(() => expect(me).toHaveBeenCalledOnce());
      previous.click();
      restock()?.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(keys).toHaveLength(1);
    } finally {
      release();
      await vi.advanceTimersByTimeAsync(0);
    }
    await vi.waitFor(() => expect(status()).toContain('Reloaded'));
    expect(keys).toHaveLength(1);
    restock().click();
    await vi.waitFor(() => expect(status()).toContain('Restocked'));
    expect(keys).toHaveLength(2);
    expect(keys[1]).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(keys[1]).not.toBe(keys[0]);
    expect(level.available).toBe(24);
  });

  it('blocks restock after /me fails and keeps the retry key when the same manager reloads', async () => {
    const { level, keys, me } = await startStock(true);
    const previous = restock();
    me.mockRejectedValueOnce(new TypeError('Identity check failed'));
    reload();
    await vi.waitFor(() => expect(status()).toContain('Identity check failed'));
    previous.click();
    restock()?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(keys).toHaveLength(1);

    reload();
    await vi.waitFor(() => expect(status()).toContain('Reloaded'));
    restock().click();
    await vi.waitFor(() => expect(status()).toContain('Restocked'));
    expect(keys).toEqual([keys[0], keys[0]]);
    expect(level.available).toBe(14);
  });

  it('requires a fresh stock read when a failed socket refresh supersedes the confirmed +10 read', async () => {
    const { level, keys, inventory } = await startStock(false);
    let release!: (result: Response) => void;
    const older = new Promise<Response>((resolve) => { release = resolve; });
    inventory.mockReturnValueOnce(older).mockRejectedValueOnce(new TypeError('Stock unavailable'));
    const previous = restock();
    previous.click();
    try {
      await vi.waitFor(() => expect(inventory).toHaveBeenCalledOnce());
      expect(level.available).toBe(14);
      socket.onEvent('order.created', {});
      await vi.waitFor(() => expect(inventory).toHaveBeenCalledTimes(2));
    } finally {
      release(Response.json([{ ...level, available: 8 }]));
      await vi.advanceTimersByTimeAsync(0);
    }
    expect.soft(status()).toMatch(/restocked.*refresh/i);
    expect(document.querySelector('tbody td:nth-child(2)')?.textContent).not.toBe('8');
    previous.click();
    restock()?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(keys).toHaveLength(1);

    reload();
    await vi.waitFor(() => expect(status()).toContain('Reloaded'));
    expect(document.querySelector('tbody td:nth-child(2)')?.textContent).toBe('14');
    restock().click();
    await vi.waitFor(() => expect(status()).toContain('Restocked'));
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
    expect(level.available).toBe(24);
  });
});
