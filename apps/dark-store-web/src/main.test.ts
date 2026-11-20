// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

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
  it('keeps floor transitions out of the manager order-console source', async () => {
    // import.meta.url is not file-scheme under jsdom; cwd varies (app dir or
    // repo root) depending on the runner, so try both roots.
    const candidates = [join(process.cwd(), 'src/main.ts'), join(process.cwd(), 'apps/dark-store-web/src/main.ts')];
    let source: string | null = null;
    for (const path of candidates) {
      try { source = await readFile(path, 'utf8'); break; } catch { /* next candidate */ }
    }
    expect(source, 'main.ts not found from cwd').toBeTruthy();
    expect(source).not.toContain('data-pick=');
    expect(source).not.toContain('data-pack=');
    expect(source).not.toContain('Start picking');
    expect(source).not.toContain('Mark packed');
    expect(source).toContain('Waiting for picker');
    expect(source).toContain('Packing in progress');
  });
});


describe('dark-store live refresh scheduling', () => {
  it('coalesces socket refresh bursts and queues one follow-up behind active reads', async () => {
    const candidates = [join(process.cwd(), 'src/main.ts'), join(process.cwd(), 'apps/dark-store-web/src/main.ts')];
    let source: string | null = null;
    for (const path of candidates) {
      try { source = await readFile(path, 'utf8'); break; } catch { /* next candidate */ }
    }
    expect(source, 'main.ts not found from cwd').toBeTruthy();
    expect(source).toContain('function scheduleLiveRefresh(): void');
    expect(source).toContain('if (!token || liveRefreshTimer || liveRefreshQueued) return;');
    expect(source).toContain('if (refreshInFlightCount > 0)');
    expect(source).toContain('liveRefreshQueued = true;');
    expect(source).toContain('scheduleLiveRefresh();');
  });
});
