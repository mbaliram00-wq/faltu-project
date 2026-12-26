// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { connectOpsSocket } from '@faltu/utils/ws';
import { createOpsSection } from './sections/ops-section.js';

// Session and socket helpers are stubbed so the module boots logged-out and the
// OTP login flow below can be driven entirely through the UI.
vi.mock('@faltu/utils/login-otp', () => ({
  LoginOtpError: class extends Error {},
  clearLegacyAuthStorage: () => {},
  readCsrfHeader: () => ({}),
  restoreBrowserSession: vi.fn(async () => null),
  sendLoginOtp: async () => ({ resendAfter: 30 }),
  verifyLoginOtp: async () => ({ role: 'admin', token: 'ws-handshake-token' }),
}));
vi.mock('@faltu/utils/ws', () => ({ connectOpsSocket: vi.fn(() => ({ close: () => {} })) }));
import type { OpsMetrics } from '@faltu/api-client';
import { captureActiveControl, captureFocusLocator, captureFormControls, focusDialog, handleDialogKeydown, restoreActiveControl, restoreFocusLocator, restoreFormControls, setDialogBackgroundInert } from './lib/dom-interaction.js';
import { createLatestRequestGuard } from './lib/latest-request.js';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  // Shape-aware endpoint stubs so a signed-in refresh() can complete.
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' ? input : String(input)).pathname;
    if (path === '/me') return new Response(JSON.stringify({ sub: 'admin-1', role: 'admin' }), { status: 200 });
    if (path === '/ops/alerts') {
      return new Response(JSON.stringify({ slaBreaches: [], moneyExceptions: [] }), { status: 200 });
    }
    if (path === '/ops/metrics') {
      return new Response(
        JSON.stringify({ velocity: { perMinute: 0 }, fleet: null, activeByStatus: {}, topSurgeZones: [], errors: null }),
        { status: 200 },
      );
    }
    if (path === '/readyz' || path === '/health') return new Response('{}', { status: 200 });
    return new Response('[]', { status: 200 });
  }) as never;
});

describe('admin-web boot', () => {
  it('renders the secure admin sign-in shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('faltu');
    expect(html).toContain('OPERATIONS CONSOLE');
    expect(html).toContain('Administrator sign in');
    expect(html).toContain('Verify your identity');
    expect(html).toContain('Secure administrator access');
    expect(html).toContain('class="admin-brand" href="#"');
    // Global operations data and privileged controls stay hidden until an admin session is valid.
    expect(html).not.toContain('panel-overview');
    expect(html).not.toContain('panel-support');
    expect(html).not.toContain('id="signout"');
    expect(html).not.toContain('id="reload"');
    expect(html).not.toContain('Dispatch queue');
    expect(html.length).toBeGreaterThan(100);
  });
});

describe('admin operations dashboard', () => {
  it('renders KPIs and fits the current rider set without a hard-coded city anchor', async () => {
    const metrics = {
      velocity: { perMinute: 3 },
      fleet: { availableRiders: 4, poolSize: 7, surgeMultiplier: 1 },
      activeByStatus: { PICKING: 2 },
      topSurgeZones: [],
      errors: null,
    } as unknown as OpsMetrics;
    const section = createOpsSection({
      fetchMetrics: vi.fn(async () => metrics),
      fetchAlerts: vi.fn(async () => ({ slaBreaches: [], moneyExceptions: [] })),
    });
    await section.load();
    section.recordFix({ riderId: 'rider-1', lat: 25.6, lng: 85.1 });
    const html = section.render(new Set());
    expect(html).toContain('Orders / min');
    expect(html).toContain('Available riders');
    expect(html).toContain('Money exceptions');
    expect(html).toContain('Fleet position spread');
    expect(html).toContain('rider-1');
    expect(html).not.toContain('Gurgaon');
  });
});

describe('admin DOM interaction resilience', () => {
  it('restores a focused input draft, cursor and focus after a DOM replacement', () => {
    const root = document.querySelector<HTMLElement>('#app')!;
    root.innerHTML = '<input id="draft-field" value="initial">';
    const input = root.querySelector<HTMLInputElement>('#draft-field')!;
    input.value = 'operator draft';
    input.focus();
    input.setSelectionRange(2, 8);

    const snapshot = captureActiveControl(root);
    root.innerHTML = '<input id="draft-field" value="initial">';
    expect(restoreActiveControl(root, snapshot)).toBe(true);

    const restored = root.querySelector<HTMLInputElement>('#draft-field')!;
    expect(restored.value).toBe('operator draft');
    expect(restored.selectionStart).toBe(2);
    expect(restored.selectionEnd).toBe(8);
    expect(document.activeElement).toBe(restored);
  });

  it('preserves non-focused input, textarea and select drafts across a root render', () => {
    const root = document.querySelector<HTMLElement>('#app')!;
    root.innerHTML = '<input id="store-draft"><textarea id="reply-draft"></textarea><select id="status-draft"><option value="OPEN">Open</option><option value="CLOSED">Closed</option></select><button id="refresh">Refresh</button>';
    root.querySelector<HTMLInputElement>('#store-draft')!.value = 'unsaved-store';
    root.querySelector<HTMLTextAreaElement>('#reply-draft')!.value = 'unsent reply';
    root.querySelector<HTMLSelectElement>('#status-draft')!.value = 'CLOSED';
    root.querySelector<HTMLButtonElement>('#refresh')!.focus();

    const snapshots = captureFormControls(root);
    root.innerHTML = '<input id="store-draft"><textarea id="reply-draft"></textarea><select id="status-draft"><option value="OPEN">Open</option><option value="CLOSED">Closed</option></select><button id="refresh">Refresh</button>';
    restoreFormControls(root, snapshots);

    expect(root.querySelector<HTMLInputElement>('#store-draft')!.value).toBe('unsaved-store');
    expect(root.querySelector<HTMLTextAreaElement>('#reply-draft')!.value).toBe('unsent reply');
    expect(root.querySelector<HTMLSelectElement>('#status-draft')!.value).toBe('CLOSED');
  });

  it('restores focus by a stable data attribute when a control has no id', () => {
    const root = document.querySelector<HTMLElement>('#app')!;
    root.innerHTML = '<button data-admin-action="refund">Refund</button>';
    const original = root.querySelector<HTMLButtonElement>('button')!;
    original.focus();
    const locator = captureFocusLocator(root, original);

    root.innerHTML = '<button data-admin-action="refund">Refund current order</button>';
    const restored = restoreFocusLocator(root, locator);
    restored?.focus();

    expect(restored).toBe(root.querySelector('button'));
    expect(document.activeElement).toBe(restored);
  });

  it('wraps Tab and Shift+Tab within the modal focus order', () => {
    const root = document.querySelector<HTMLElement>('#app')!;
    root.innerHTML = '<section role="dialog" tabindex="-1"><button id="first">Cancel</button><input id="middle"><button id="last">Confirm</button></section>';
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
    const first = root.querySelector<HTMLButtonElement>('#first')!;
    const last = root.querySelector<HTMLButtonElement>('#last')!;

    last.focus();
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    handleDialogKeydown(dialog, forward, () => undefined);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    handleDialogKeydown(dialog, backward, () => undefined);
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it('makes the page inert and hidden from assistive technology while a dialog is open', () => {
    const root = document.querySelector<HTMLElement>('#app')!;
    root.innerHTML = '<main><button id="background-action">Background action</button></main><section role="dialog" aria-modal="true">Dialog</section>';
    const page = root.querySelector<HTMLElement>('main')!;

    setDialogBackgroundInert(root, true);
    expect(page.hasAttribute('inert')).toBe(true);
    expect(page.getAttribute('aria-hidden')).toBe('true');

    setDialogBackgroundInert(root, false);
    expect(page.hasAttribute('inert')).toBe(false);
    expect(page.hasAttribute('aria-hidden')).toBe(false);
  });

  it('moves focus to the first dialog control when opened', () => {
    const root = document.querySelector<HTMLElement>('#app')!;
    root.innerHTML = '<section role="dialog" tabindex="-1"><input id="reason"><button>Cancel</button></section>';
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
    const reason = root.querySelector<HTMLInputElement>('#reason')!;

    focusDialog(dialog);
    expect(document.activeElement).toBe(reason);
  });

  it('routes Escape to the modal dismissal callback', () => {
    const root = document.querySelector<HTMLElement>('#app')!;
    root.innerHTML = '<section role="dialog" tabindex="-1"><button>Cancel</button></section>';
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
    const onEscape = vi.fn();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    handleDialogKeydown(dialog, event, onEscape);
    expect(event.defaultPrevented).toBe(true);
    expect(onEscape).toHaveBeenCalledOnce();
  });
});

describe('latest request guard', () => {
  it('invalidates older work when a newer request starts or the session is invalidated', () => {
    const guard = createLatestRequestGuard();
    const isOlderCurrent = guard.begin();
    const isLatestCurrent = guard.begin();

    expect(isOlderCurrent()).toBe(false);
    expect(isLatestCurrent()).toBe(true);

    guard.invalidate();
    expect(isLatestCurrent()).toBe(false);
  });
});


describe('admin signed-in workspace', () => {
  it('hides the login form once an admin session is established', async () => {
    vi.resetModules();
    document.body.innerHTML = '<div id="app"></div>';
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const phone = document.querySelector<HTMLInputElement>('#auth-phone');
    if (!phone) throw new Error('login form not rendered');
    phone.value = '9999999999';
    (document.querySelector('#auth-send') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 20));
    (document.querySelector('#auth-verify') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 120));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('panel-overview'); // workspace rendered
    expect(html).toContain('Sign out');
    // Regression: the logged-out login form must not leak into the workspace.
    expect(html).not.toContain('We text a code to a provisioned admin number');
    expect(html).not.toContain('id="auth-phone"');
    expect(html).not.toContain('id="auth-send"');
    expect(html).not.toContain('Administrator sign in');
  });
});

describe('admin inventory restocks', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.mocked(connectOpsSocket).mockClear();
    document.body.innerHTML = '<div id="app"></div>';
    const { restoreBrowserSession } = await import('@faltu/utils/login-otp');
    vi.mocked(restoreBrowserSession).mockResolvedValueOnce('admin-session');
    return () => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });

  const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();
  const load = async (store: string) => {
    document.querySelector<HTMLInputElement>('#invStoreId')!.value = store;
    click('#loadInv');
    await vi.waitFor(() => expect(document.querySelector(`[data-restock="milk"][data-store="${store}"]:enabled`)).toBeTruthy());
  };

  it('reuses an uncertain write only for the same store, product and quantity', async () => {
    const fallback = globalThis.fetch;
    const writes: { path: string; quantity: number; key: string | null }[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const level = { storeId: path.split('/')[2], productId: 'milk', available: 4, reserved: 0 };
      if (/^\/inventory\/store-[ab]$/.test(path)) return Response.json([level]);
      if (path.endsWith('/restock') && init?.method === 'POST') {
        const { quantity } = JSON.parse(String(init.body));
        writes.push({ path, quantity, key: new Headers(init.headers).get('Idempotency-Key') });
        if (writes.length === 1) throw new TypeError('Response lost');
        if (writes.length === 4) return Response.json({ ...level, storeId: 'store-b' });
        return Response.json(level);
      }
      return fallback(input, init);
    });
    await import('./main');
    const confirm = async (selector: string) => {
      const count = writes.length;
      click(selector);
      click('#confirm-yes');
      await vi.waitFor(() => {
        expect(writes).toHaveLength(count + 1);
        expect(document.querySelector<HTMLButtonElement>(selector)?.disabled).toBe(false);
        expect(document.querySelector('.admin-status')?.textContent).toBeTruthy();
      });
    };
    await vi.waitFor(() => expect(document.querySelector('#invStoreId')).toBeTruthy());
    await load('store-a');
    await confirm('[data-restock]');
    await confirm('[data-restock50]');
    await load('store-b');
    await confirm('[data-restock]');
    await load('store-a');
    await confirm('[data-restock]');
    expect(document.querySelector('.admin-status')?.textContent).not.toContain('Restocked');
    await confirm('[data-restock]');
    await confirm('[data-restock]');

    const [first, larger, otherStore, mismatched, retry, next] = writes;
    for (const write of writes) expect(write.key).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(first).toMatchObject({ path: '/inventory/store-a/milk/restock', quantity: 10 });
    expect(larger.quantity).toBe(50);
    expect(otherStore.path).toBe('/inventory/store-b/milk/restock');
    expect(mismatched).toEqual(first);
    expect(retry).toEqual(first);
    expect(new Set([first.key, larger.key, otherStore.key, next.key]).size).toBe(4);
  });

  const status = () => document.querySelector('.admin-status')?.textContent;
  const restock = () => document.querySelector<HTMLButtonElement>('[data-restock="milk"]');

  async function loseRestockReply() {
    const fallback = globalThis.fetch;
    const me = vi.fn(async () => Response.json({ sub: 'admin-1', role: 'admin' }));
    const level = { storeId: 'store-a', productId: 'milk', available: 4, reserved: 0 };
    const keys: (string | null)[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === '/me') return me();
      if (path === '/inventory/store-a') return Response.json([level]);
      if (path.endsWith('/restock') && init?.method === 'POST') {
        keys.push(new Headers(init.headers).get('Idempotency-Key'));
        if (keys.length === 1) {
          level.available += 10;
          throw new TypeError('Response lost after commit');
        }
        return Response.json(level);
      }
      return fallback(input, init);
    });
    await import('./main');
    await vi.waitFor(() => expect(document.querySelector('#invStoreId')).toBeTruthy());
    await load(level.storeId);
    restock()!.click();
    click('#confirm-yes');
    await vi.waitFor(() => expect(status()).toMatch(/restock unconfirmed/i));
    expect(keys[0]).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    me.mockClear();
    return { me, keys };
  }

  it('blocks an open restock confirmation while a live refresh checks a new admin for the same store', async () => {
    const { me, keys } = await loseRestockReply();
    restock()!.click();
    const confirm = document.querySelector<HTMLButtonElement>('#confirm-yes')!;
    const [socket] = vi.mocked(connectOpsSocket).mock.calls.find(([options]) => !options.getChannel)!;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    me.mockImplementation(async () => {
      await pending;
      return Response.json({ sub: 'admin-2', role: 'admin' });
    });
    socket.onEvent('order.created', {});
    try {
      await vi.waitFor(() => expect(me).toHaveBeenCalledOnce());
      confirm.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(keys).toHaveLength(1);
    } finally {
      release();
      await vi.advanceTimersByTimeAsync(0);
    }
    await vi.waitFor(() => expect(document.querySelector('#panel-inventory td .badge')?.textContent).toBe('14'));
    expect(keys).toHaveLength(1);
    restock()!.click();
    const current = document.querySelector<HTMLButtonElement>('#confirm-yes')!;
    expect(current).toBeTruthy();
    expect(current).not.toBe(confirm);
    confirm.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(keys).toHaveLength(1);
    expect(document.querySelector('#confirm-yes')).toBe(current);
    current.click();
    await vi.waitFor(() => expect(status()).toContain('Restocked'));
    expect(keys).toHaveLength(2);
    expect(keys[1]).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it.each(['network error', 'empty 503 message'])('blocks restock after /me fails (%s) and keeps the same admin’s retry key', async (failure) => {
    const { me, keys } = await loseRestockReply();
    const previous = restock()!;
    if (failure === 'network error') {
      me.mockRejectedValueOnce(new TypeError('Identity check failed'));
    } else {
      me.mockResolvedValueOnce(Response.json({ error: { code: 'HTTP_ERROR', message: '' } }, { status: 503 }));
    }
    click('#reload');
    await vi.waitFor(() => expect(me).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(0);
    expect.soft(document.querySelector('#retry-refresh')?.textContent).toBe('Retry');
    previous.click();
    restock()?.click();
    document.querySelector<HTMLButtonElement>('#confirm-yes')?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(keys).toHaveLength(1);

    click('#reload');
    await vi.waitFor(() => expect(status()).toContain('Reloaded'));
    restock()!.click();
    click('#confirm-yes');
    await vi.waitFor(() => expect(status()).toContain('Restocked'));
    expect(keys).toEqual([keys[0], keys[0]]);
  });

  it('discards an old inventory read when switching stores offline and retries the selected store', async () => {
    const fallback = globalThis.fetch;
    const level = { productId: 'milk', reserved: 0 };
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const readA = vi.fn(async () => {
      await pending;
      return Response.json([{ ...level, storeId: 'store-a', available: 8 }]);
    });
    const readB = vi.fn(() => Response.json([{ ...level, storeId: 'store-b', available: 21 }]));
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === '/inventory/store-a') return readA();
      if (path === '/inventory/store-b') return readB();
      return fallback(input, init);
    });
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const store = () => document.querySelector<HTMLInputElement>('#invStoreId')!;
    const available = () => document.querySelector('#panel-inventory td .badge')?.textContent;
    try {
      await import('./main');
      await vi.waitFor(() => expect(store()).toBeTruthy());
      store().value = 'store-a';
      click('#loadInv');
      await vi.waitFor(() => expect(readA).toHaveBeenCalledOnce());
      online.mockReturnValue(false);
      store().value = 'store-b';
      click('#loadInv');
      await vi.waitFor(() => expect(document.querySelector('#retry-refresh')).toBeTruthy());
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(store().value).toBe('store-b');
      expect(readB).not.toHaveBeenCalled();
      expect.soft(available()).not.toBe('8');
      expect.soft(status()).not.toContain('Inventory loaded');
      expect(document.querySelector('[data-restock]:enabled, [data-restock50]:enabled')).toBeNull();

      online.mockReturnValue(true);
      click('#retry-refresh');
      await vi.waitFor(() => expect(available()).toBe('21'));
      expect(readB).toHaveBeenCalledOnce();
      expect(document.querySelector('#retry-refresh')).toBeNull();
      expect(status()).not.toContain('Offline');
      expect(document.querySelector('[data-restock="milk"][data-store="store-b"]:enabled')).toBeTruthy();
    } finally {
      release();
      online.mockRestore();
    }
  });

  it('keeps the previous store’s history and late reconciliation out of an offline store switch', async () => {
    const fallback = globalThis.fetch;
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finish = resolve; });
    const reconcile = vi.fn(() => pending);
    const stamp = '2026-01-01T00:00:00Z';
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const storeId = path.split('/')[2];
      if (/^\/inventory\/store-[ab]$/.test(path)) return Response.json([{ storeId, productId: 'milk', available: 4, reserved: 0 }]);
      if (path === '/inventory/store-a/summary') return Response.json({ storeId, totalProducts: 83, outCount: 0, lowCount: 1 });
      if (path === '/inventory/store-a/adjustments') return Response.json([{ storeId, productId: 'egg-a', createdAt: stamp, fromQty: 2, toQty: 3, delta: 1 }]);
      if (path === '/inventory/store-a/reconcile') return reconcile();
      if (path === '/inventory/store-b/reconcile') return Response.json({ storeId, checkedAt: stamp, discrepancies: [], stuckOperations: [] });
      return fallback(input, init);
    });
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const panel = () => document.querySelector('#panel-inventory')!.textContent;
    try {
      await import('./main');
      await vi.waitFor(() => expect(document.querySelector('#invStoreId')).toBeTruthy());
      await load('store-a');
      expect(panel()).toContain('egg-a');
      expect(panel()).toContain('83');
      click('#runInvReconciliation');
      await vi.waitFor(() => expect(reconcile).toHaveBeenCalledOnce());
      online.mockReturnValue(false);
      document.querySelector<HTMLInputElement>('#invStoreId')!.value = 'store-b';
      click('#loadInv');
      await vi.waitFor(() => expect(document.querySelector('#retry-refresh')).toBeTruthy());
      expect.soft(panel()).not.toContain('egg-a');
      expect.soft(document.querySelector('#panel-inventory .admin-inventory-summary')).toBeNull();
      online.mockReturnValue(true);
      click('#retry-refresh');
      await vi.waitFor(() => expect(document.querySelector('[data-restock][data-store="store-b"]:enabled')).toBeTruthy());
      finish(Response.json({ storeId: 'store-a', checkedAt: stamp, discrepancies: [{ kind: 'COUNT', detail: 'old count' }], stuckOperations: [] }));
      await vi.advanceTimersByTimeAsync(0);
      expect.soft(document.querySelector('.admin-recon-report')).toBeNull();
      expect.soft(status()).not.toContain('Reconciliation checked');
      click('#runInvReconciliation');
      await vi.waitFor(() => expect(panel()).toContain('No discrepancies'));
    } finally {
      online.mockRestore();
    }
  });
});
