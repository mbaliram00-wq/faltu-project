// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('admin-web boot', () => {
  it('renders the Faltu Admin Ops shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('Faltu Admin');
    expect(html).toContain('faltu');
    expect(html).toContain('OPERATIONS CONSOLE');
    expect(html).toContain('Administrator sign in');
    expect(html).toContain('Verify your identity');
    expect(html).toContain('Secure administrator access');
    // Global operations data must stay hidden until an admin session is valid.
    expect(html).not.toContain('panel-overview');
    expect(html).not.toContain('Dispatch queue');
    expect(html.length).toBeGreaterThan(100);
  });
});
