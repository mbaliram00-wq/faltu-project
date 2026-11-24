// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  socket: { reconnect: vi.fn(), close: vi.fn() },
  options: null as null | { getToken: () => string | null; onEvent: (name: string, data: unknown) => void },
  api: {
    me: vi.fn(async () => ({ sub: 'user-a', role: 'supplier', storeId: 'store-a' })),
    getStore: vi.fn(async (id: string) => ({ id, name: id === 'store-b' ? 'Outlet B' : 'Outlet A' })),
    listStoreProducts: vi.fn(async () => []),
    listStoreInventory: vi.fn(async () => []),
    listReplenishments: vi.fn(async (): Promise<unknown[]> => []),
    receiveReplenishment: vi.fn(async (_input: unknown) => ({ receipt: { id: 'receipt-committed' } })), 
    listSupplyOrders: vi.fn(async () => []),
    listSupplierStatements: vi.fn(async () => []),
    listNotifications: vi.fn(async () => []),
  },
}));

vi.mock('@faltu/utils/ws', () => ({
  connectOpsSocket: vi.fn((options: typeof mocks.options) => {
    mocks.options = options;
    return mocks.socket;
  }),
}));
vi.mock('@faltu/api-client', () => ({
  createApiClient: () => mocks.api,
}));

const wait = (condition: () => boolean) => vi.waitFor(() => expect(condition()).toBe(true), { timeout: 5000 });

function fetchAuth(url: string): Response {
  if (url.endsWith('/auth/refresh')) return new Response('{}', { status: 401 });
  if (url.endsWith('/auth/otp/send')) {
    return new Response(JSON.stringify({
      otpLength: 6, expiresIn: 300, resendAfter: 60, remainingAttempts: 5,
    }), { status: 200 });
  }
  if (url.endsWith('/auth/otp/verify')) {
    return new Response(JSON.stringify({
      token: 'ephemeral-session-a', role: 'supplier', storeId: 'store-a', userId: 'user-a',
    }), { status: 200 });
  }
  if (url.endsWith('/auth/logout')) return new Response('{"ok":true}', { status: 200 });
  throw new Error('Unexpected fetch: ' + url);
}

async function signIn() {
  await wait(() => !!document.querySelector('#send-otp'));
  const phone = document.querySelector<HTMLInputElement>('#auth-phone');
  expect(phone).not.toBeNull();
  phone!.value = '9876543210';
  document.querySelector<HTMLButtonElement>('#send-otp')?.click();
  await wait(() => !!document.querySelector('#verify-otp'));
  const code = document.querySelector<HTMLInputElement>('#auth-code');
  expect(code).not.toBeNull();
  code!.value = '123456';
  document.querySelector<HTMLButtonElement>('#verify-otp')?.click();
  // The navigation renders as soon as /me returns, before store/receipt
  // refresh and the login finally block have finished. Wait for the actual
  // usable authenticated state, not merely the presence of markup.
  await wait(() => {
    const logout = document.querySelector<HTMLButtonElement>('#logout');
    return !!logout && !logout.disabled && !!document.querySelector('[data-tab="replenish"]');
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe('supplier OTP, WebSocket lifecycle and tenant isolation', () => {
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    // Explicitly use jsdom's browser Storage, not Node's competing global.
    // Seed a retired token to ensure the cleanup assertion cannot pass vacuously.
    vi.stubGlobal('localStorage', window.localStorage);
    localStorage.setItem('faltu_supplier_token', 'legacy-test-token');
    expect(localStorage.getItem('faltu_supplier_token')).toBe('legacy-test-token');
    globalThis.fetch = vi.fn(async (url: string) => fetchAuth(String(url))) as never;
    await import('./main');
    await wait(() => !!document.querySelector('#auth-phone'));
  });

  afterAll(() => { vi.unstubAllGlobals(); });

  it('does not open a live socket before a verified session, and reconnects on OTP login', async () => {
    expect(mocks.socket.reconnect).not.toHaveBeenCalled();
    expect(mocks.options?.getToken()).toBeNull();
    await signIn();
    await wait(() => mocks.socket.reconnect.mock.calls.length === 1);
    expect(mocks.options?.getToken()).toBe('ephemeral-session-a');
    expect(document.querySelector('#app')?.textContent).toContain('Outlet A');
    expect(localStorage.getItem('faltu_supplier_token')).toBeNull();
    expect(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .map(key => key === null ? null : localStorage.getItem(key))).not.toContain('ephemeral-session-a');
  });

  it('keeps one receipt identity across failed HTTP responses and refuses writes without durable retry storage', async () => {
    const request = {
      id: 'request-1', storeId: 'store-a', productId: 'product-1',
      status: 'OPEN', quantity: 2, receivedQuantity: 0, pendingQuantity: 0,
      remainingQuantity: 2, pendingReceipts: [],
    };
    mocks.api.listReplenishments.mockResolvedValue([request]);
    mocks.options?.onEvent('stock-changed', {});
    await wait(() => mocks.api.listReplenishments.mock.calls.length > 1);
    document.querySelector<HTMLButtonElement>('[data-tab="replenish"]')?.click();
    await wait(() => !!document.querySelector('[data-receive="request-1"]'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    let uuid = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: () => '00000000-0000-4000-8000-' + String(++uuid).padStart(12, '0'),
    });
    mocks.api.receiveReplenishment.mockClear();

    const storageFailure = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    document.querySelector<HTMLButtonElement>('[data-receive="request-1"]')?.click();
    await wait(() => (document.querySelector('#app')?.textContent ?? '').includes('No inventory write was sent.'));
    expect(mocks.api.receiveReplenishment).not.toHaveBeenCalled();
    storageFailure.mockRestore();

    mocks.api.receiveReplenishment.mockRejectedValueOnce(new Error('network response lost'));
    document.querySelector<HTMLButtonElement>('[data-receive="request-1"]')?.click();
    await wait(() => mocks.api.receiveReplenishment.mock.calls.length === 1);
    await wait(() => (document.querySelector('#app')?.textContent ?? '').includes('network response lost'));
    await wait(() => document.querySelector<HTMLButtonElement>('[data-receive="request-1"]')?.disabled === false);
    const first = mocks.api.receiveReplenishment.mock.calls[0]?.[0] as { receiptId: string; quantity: number };
    expect(first.quantity).toBe(2);
    expect(first.receiptId).toMatch(/^00000000-0000-4000-8000-/);

    document.querySelector<HTMLButtonElement>('[data-receive="request-1"]')?.click();
    await wait(() => mocks.api.receiveReplenishment.mock.calls.length === 2);
    const second = mocks.api.receiveReplenishment.mock.calls[1]?.[0] as { receiptId: string };
    expect(second.receiptId).toBe(first.receiptId);
    await wait(() => (document.querySelector('#app')?.textContent ?? '').includes('Received 2'));
    await wait(() => document.querySelector<HTMLButtonElement>('#logout')?.disabled === false);
    confirm.mockRestore();
    mocks.api.listReplenishments.mockResolvedValue([]);
  });

  it('closes the authenticated channel and clears data after server-confirmed logout', async () => {
    document.querySelector<HTMLButtonElement>('#logout')?.click();
    await wait(() => {
      const send = document.querySelector<HTMLButtonElement>('#send-otp');
      return !!send && !send.disabled;
    });
    expect(mocks.options?.getToken()).toBeNull();
    expect(mocks.socket.reconnect).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-tab="replenish"]')).toBeNull();
    expect(document.querySelector('#app')?.textContent).not.toContain('Outlet A');
  });

  it('rejects a changed staff cookie and ignores older /me results without exposing either tenant', async () => {
    await signIn();
    await wait(() => mocks.socket.reconnect.mock.calls.length === 3);
    const old = deferred<{ sub: string; role: string; storeId: string }>();
    const next = deferred<{ sub: string; role: string; storeId: string }>();
    mocks.api.me.mockImplementationOnce(() => old.promise).mockImplementationOnce(() => next.promise);
    expect(mocks.options?.onEvent).toBeDefined();
    mocks.options!.onEvent('stock-changed', {});
    mocks.options!.onEvent('stock-changed', {});
    next.resolve({ sub: 'user-b', role: 'supplier', storeId: 'store-b' });
    await wait(() => (document.querySelector('#app')?.textContent ?? '').includes('Sign in again.'));
    old.resolve({ sub: 'user-a', role: 'supplier', storeId: 'store-a' });
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector('#auth-phone')).not.toBeNull();
    expect(document.querySelector('#app')?.textContent).not.toContain('Outlet B');
    expect(document.querySelector('#app')?.textContent).not.toContain('Outlet A');
    expect(mocks.options?.getToken()).toBeNull();
  });
});
