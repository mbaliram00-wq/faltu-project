// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('partner-web boot', () => {
  it('renders the Faltu Partner shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('Faltu Partner');
    expect(html.length).toBeGreaterThan(100);
  });
});
