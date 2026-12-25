// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';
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
vi.mock('@faltu/utils/ws', () => ({ connectOpsSocket: () => ({ close: () => {} }) }));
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
  it('reuses an uncertain write only for the same store, product and quantity', async ({ onTestFinished }) => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    document.body.innerHTML = '<div id="app"></div>';
    const { restoreBrowserSession } = await import('@faltu/utils/login-otp');
    vi.mocked(restoreBrowserSession).mockResolvedValueOnce('admin-session');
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
    const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();
    const load = async (store: string) => {
      document.querySelector<HTMLInputElement>('#invStoreId')!.value = store;
      click('#loadInv');
      await vi.waitFor(() => expect(document.querySelector(`[data-restock="milk"][data-store="${store}"]`)).toBeTruthy());
    };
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
});
