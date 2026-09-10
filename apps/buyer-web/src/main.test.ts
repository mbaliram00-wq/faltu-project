// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

/**
 * Boot smoke: the app must render its shell without throwing under a stubbed
 * network. Catches import-time DOM/global breakage (the whole render path).
 */
beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('buyer-web boot', () => {
  it('renders the Faltu Buyer shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('Faltu');
    expect(html.length).toBeGreaterThan(100);
  });

  it('renders structural elements', async () => {
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('showDevTools');
    expect(html).toContain('app-layout');
  });
});