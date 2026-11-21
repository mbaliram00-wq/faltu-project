// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('supplier-web boot', () => {
  it('renders the Faltu Supplier shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('Faltu Supplier');
    expect(html.length).toBeGreaterThan(100);
  });

  it('does not expose direct stock-adjustment shortcuts', () => {
    expect(document.querySelectorAll('[data-restock]')).toHaveLength(0);
  });

  it('disables replenishment creation without a partner or admin session', () => {
    const tab = document.querySelector<HTMLButtonElement>('[data-tab="replenish"]');
    expect(tab).not.toBeNull();
    tab?.click();
    const button = document.querySelector<HTMLButtonElement>('#raise-replenishment');
    expect(button).not.toBeNull();
    expect(button?.disabled).toBe(true);
  });
});
