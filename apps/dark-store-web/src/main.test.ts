// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('dark-store-web boot', () => {
  it('renders the Faltu Dark Store shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('Faltu Dark Store');
    expect(html.length).toBeGreaterThan(100);
  });
});


describe('dark-store floor workflow ownership', () => {
  it('renders the manager order console without direct picker or packer controls', async () => {
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).not.toContain('data-pick=');
    expect(html).not.toContain('data-pack=');
    expect(html).not.toContain('Start picking');
    expect(html).not.toContain('Mark packed');
  });
});
