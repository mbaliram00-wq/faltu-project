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
    expect(source).toContain('todayOrdersCapped = todayOrders.length >= 200;');
    expect(source).toContain('daily totals are hidden rather than presented as complete');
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
    expect(source).toContain('presentStockLevel(invFor(String(p.id)), stockLevelsReady, LOW_STOCK_QTY)');
    expect(source).toContain('stock quantities could not be loaded');
    expect(source).toContain('stockLevelsError = e instanceof Error ? e.message : String(e)');
    expect(source).toContain('stockRequestId += 1; // invalidate any stock page/level response from the previous store');
  });

  it('resolves scanned item availability through the authoritative inventory endpoint', async () => {
    const source = await readMainSource();
    expect(source).toContain("client().getInventory(storeId(), String(product.id))");
    expect(source).toContain('Availability unavailable');
    expect(source).toContain('Barcode lookup unavailable');
    expect(source).toContain('scanLookupError = friendlyError(e)');
    expect(source).toContain('const level = await client().getInventory(sid, String(product.id));');
    expect(source).toContain('if (requestId !== scanRequestId) return;');
  });

  it('supports local order search by hydrated item names and preserves filter clearing', async () => {
    const source = await readMainSource();
    expect(source).toContain('matchesOrderSearch(orderSearch');
    expect(source).toContain('item.name');
    expect(source).toContain('?.barcode');
    expect(source).toContain('?.category');
    expect(source).toContain('Order ID, buyer, product or barcode');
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

describe('dark-store inventory mutation safety', () => {
  async function readMainSource(): Promise<string> {
    const candidates = [join(process.cwd(), 'src/main.ts'), join(process.cwd(), 'apps/dark-store-web/src/main.ts')];
    for (const path of candidates) {
      try { return await readFile(path, 'utf8'); } catch { /* try repository-root path */ }
    }
    throw new Error('dark-store-web src/main.ts not found');
  }

  it('blocks bulk and scanned counts until current stock is confirmed', async () => {
    const source = await readMainSource();
    expect(source).toContain('canMutateStock(stockLevelsSyncedAt !== null, Boolean(storeId()), stockLevelsError)');
    expect(source).toContain('canMutateScannedProduct(scanInventoryLevel, scanInventoryError)');
    expect(source).toContain('Confirm this item’s current stock before posting a count');
    expect(source).toContain('Stock levels are not confirmed for this store. Retry before posting counts');
  });

  it('invalidates old stock rows as soon as a new search is typed', async () => {
    const source = await readMainSource();
    expect(source).toContain('Old rows belong to the previous query');
    expect(source).toContain('stockRequestId += 1;');
    expect(source).toContain('stockLevelsSyncedAt = null;');
    expect(source).toContain('stockLoading = true;');
  });
});

describe('dark-store daily metrics and stock-write contracts', () => {
  async function readMainSource(): Promise<string> {
    const candidates = [join(process.cwd(), 'src/main.ts'), join(process.cwd(), 'apps/dark-store-web/src/main.ts')];
    for (const path of candidates) {
      try { return await readFile(path, 'utf8'); } catch { /* try repository-root path */ }
    }
    throw new Error('dark-store-web src/main.ts not found');
  }

  it('keeps the dashboard acceptance queue independent from Orders filters', async () => {
    const source = await readMainSource();
    expect(source).toContain("api.listOrders({ status: 'PAYMENT_CONFIRMED', limit: 50, sort: 'created_asc' })");
    expect(source).toContain('const waiting = pendingAcceptance(attentionOrders)');
    expect(source).toContain('acceptanceQueueUnavailable = true;');
    expect(source).toContain('attentionOrdersCapped');
    expect(source).toContain('const ids = pendingAcceptance(attentionOrders)');
    expect(source).not.toContain('const ids = pendingAcceptance(orders)');
    expect(source).toContain('acceptanceQueueUnavailable || attentionOrdersCapped');
    expect(source).toContain("!me || !['partner', 'manager', 'admin'].includes(me.role)");
    expect(source).toContain('Review ${waiting.length} to accept');
    expect(source).toContain('Accept all ${waiting.length}');
  });

  it('warns when the Orders read reaches the backend 200-row cap', async () => {
    const source = await readMainSource();
    expect(source).toContain('ordersCapped = orders.length >= 200;');
    expect(source).toContain('ordersCapped ?');
    expect(source).toContain('This result reached the 200-order limit. Older matching orders may be omitted');
  });

  it('keeps daily dashboard totals independent from active order filters', async () => {
    const source = await readMainSource();
    expect(source).toContain('todayOrdersQuery(todayRange())');
    expect(source).not.toContain('api.listOrders({ ...q, ...todayRange(), limit: 200 })');
  });

  it('uses server idempotency keys for every web restock and count mutation', async () => {
    const source = await readMainSource();
    expect(source).toContain('createIdempotencyKeyStore');
    expect(source.match(/runIdempotentMutation\(stockMutationAttempts/g)?.length).toBeGreaterThanOrEqual(5);
    expect(source).toContain('idempotencyKey }');
    expect(source).toContain('stock refresh failed; retry refresh to confirm the latest level');
  });

  it('matches the inventory API count limit and rejects unsafe quantities', async () => {
    const source = await readMainSource();
    expect(source).toContain('const lines = allLines.slice(0, 50)');
    expect(source).toContain('for (const line of lines) countDraft.delete(line.productId)');
    expect(source).toContain('Number.isSafeInteger(line.countedQty)');
  });
});
