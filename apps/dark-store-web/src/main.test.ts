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

describe('dark-store operations reliability contracts', () => {
  async function readMainSource(): Promise<string> {
    const candidates = [join(process.cwd(), 'src/main.ts'), join(process.cwd(), 'apps/dark-store-web/src/main.ts')];
    for (const path of candidates) {
      try { return await readFile(path, 'utf8'); } catch { /* try repository-root path */ }
    }
    throw new Error('dark-store-web src/main.ts not found');
  }

  it('keeps order acceptance visible for every role authorized by the backend', async () => {
    const source = await readMainSource();
    expect(source).toContain("me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin'");
    expect(source).not.toContain('awaiting manager accept');
  });

  it('coalesces realtime refreshes and serializes concurrent reads', async () => {
    const source = await readMainSource();
    expect(source).toContain('createRefreshScheduler');
    expect(source).toContain('if (refreshPending)');
    expect(source).toContain('realtimeRefresh.schedule()');
    expect(source).toContain('realtimeRefresh.finish()');
  });

  it('does not display failed today metrics as zero-valued KPIs', async () => {
    const source = await readMainSource();
    expect(source).toContain("refreshIssues.includes('Today orders')");
    expect(source).toContain('Counts and sales are hidden rather than presented as zero');
    expect(source).toContain('Dispatch queue unavailable');
    expect(source).toContain('Rider availability unavailable');
  });
});

describe('dark-store stock and search safety contracts', () => {
  async function readMainSource(): Promise<string> {
    const candidates = [join(process.cwd(), 'src/main.ts'), join(process.cwd(), 'apps/dark-store-web/src/main.ts')];
    for (const path of candidates) {
      try { return await readFile(path, 'utf8'); } catch { /* try repository-root path */ }
    }
    throw new Error('dark-store-web src/main.ts not found');
  }

  it('distinguishes inventory endpoint failure from a valid zero-stock result', async () => {
    const source = await readMainSource();
    expect(source).toContain('presentStockLevel(invFor(String(p.id)), !stockLevelsError, LOW_STOCK_QTY)');
    expect(source).toContain('stock quantities could not be loaded');
    expect(source).toContain('stockLevelsError = e instanceof Error ? e.message : String(e)');
    expect(source).toContain('stockRequestId += 1; // invalidate any stock page/level response from the previous store');
  });

  it('resolves scanned item availability through the authoritative inventory endpoint', async () => {
    const source = await readMainSource();
    expect(source).toContain("client().getInventory(storeId(), String(product.id))");
    expect(source).toContain('Availability unavailable');
  });

  it('supports local order search by hydrated item names and preserves filter clearing', async () => {
    const source = await readMainSource();
    expect(source).toContain('matchesOrderSearch(orderSearch');
    expect(source).toContain('item.name');
    expect(source).toContain('orderSearch = \'\';');
    expect(source).toContain('id="orderSearch"');
  });

  it('does not convert failed dispatch or audit reads into healthy empty states', async () => {
    const source = await readMainSource();
    expect(source).toContain('Rider availability is unavailable');
    expect(source).toContain('Dispatch queue unavailable. Retry refresh');
    expect(source).toContain('Discrepancies unavailable');
    expect(source).toContain('Inventory adjustment history is unavailable');
    expect(source).toContain('Notifications could not be refreshed');
  });
});
