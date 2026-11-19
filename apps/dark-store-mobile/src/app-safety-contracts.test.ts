import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';

const appSource = readFile(new URL('../App.tsx', import.meta.url), 'utf8');

describe('dark-store mobile data and mutation safety contracts', () => {
  it('uses cursor-paged store orders and a server-side daily report', async () => {
    const source = await appSource;
    expect(source).toContain("settleRead(() => activeApi.listStoreOrderPage({ limit: 200 }))");
    expect(source).toContain('api.listStoreOrderPage({ limit: 200, cursor })');
    expect(source).toContain('setOrdersCapped(nextPage.hasMore)');
    expect(source).toContain("settleRead(() => activeApi.getStoreReport(sid, 7))");
    expect(source).toContain('reportReadAvailability !== \'available\' || !todayOpsSummary');
  });

  it('uses server idempotency for restock and absolute stock-count writes', async () => {
    const source = await appSource;
    expect(source).toContain('createIdempotencyKeyStore');
    expect(source.match(/runIdempotentMutation\(stockMutationAttempts/g)?.length).toBeGreaterThanOrEqual(3);
    expect(source).toContain('api.restockInventory(sid, productId, qty, { idempotencyKey })');
    expect(source).toContain('api.postInventoryCount(sid, lines, { idempotencyKey })');
    expect(source).toContain('const lines = allLines.slice(0, 50)');
    expect(source).toContain('additional line(s) will remain in this draft');
    expect(source).toContain('title="+10"');
    expect(source).toContain('title="+50"');
    expect(source).toContain('restock(String(adjustTarget.id), 10)');
    expect(source).toContain('restock(String(adjustTarget.id), 50)');
  });

  it('invalidates stale responses and clears store-scoped state after an outlet switch', async () => {
    const source = await appSource;
    expect(source).toContain('if (requestId !== loadRequestId.current) return;');
    expect(source).toContain('loadRequestId.current += 1;');
    expect(source).toContain('scanRequestId.current += 1;');
    expect(source).toContain("setStoreId('')");
    expect(source).toContain('setInventory([])');
    expect(source).toContain('setCountDraft({})');
    expect(source).toContain("Stock count saved for the previous store · refresh the current store before continuing");
    expect(source).toContain('setScanHit(null)');
  });

  it('does not translate dispatch and rider read failures into empty operational queues', async () => {
    const source = await appSource;
    expect(source).toContain("status: 'unavailable' as const");
    expect(source).toContain('Rider availability unavailable');
    expect(source).toContain('Dispatch queue unavailable');
    expect(source).toContain("opsReadAvailability.dispatchQueue !== 'available'");
  });

  it('labels last-confirmed mobile snapshots when a refresh fails', async () => {
    const source = await appSource;
    expect(source).toContain('Last confirmed data');
    expect(source).toContain('Mutations are disabled until refresh succeeds');
    expect(source).toContain('{staleDataNotice}');
  });

  it('shows the actual filtered order count and clears view buckets when a status chip is chosen', async () => {
    const source = await appSource;
    expect(source).toContain('{filteredOrders.length} order{filteredOrders.length === 1 ? \'\' : \'s\'} shown');
    expect(source).toContain("setStatusFilter(selectedChip ? '' : s); setOrderView('');");
    expect(source).not.toContain('{inView.length}');
  });

  it('searches orders by product, brand, barcode and pack metadata', async () => {
    const source = await appSource;
    expect(source).toContain('[orders, products, inventory, inventoryReadAvailability, orderView, statusFilter, search, slaMinutes, now]');
    expect(source).toContain('matchesOrderFilter(\n          statusFilter,');
    expect(source).toContain('item.name');
    expect(source).toContain('product?.brand');
    expect(source).toContain('product?.barcode');
    expect(source).toContain('product?.category');
    expect(source).toContain('product?.packSize');
    expect(source).toContain('Order, buyer, product, brand or barcode');
  });

  it('distinguishes barcode misses from temporary lookup failures', async () => {
    const source = await appSource;
    expect(source).toContain('Barcode not found — verify the code or search by product name');
    expect(source).toContain('Barcode lookup unavailable');
    expect(source).toContain('requestId !== scanRequestId.current');
  });

  it('loads a switched outlet using the new server-issued bearer token immediately', async () => {
    const source = await appSource;
    expect(source).toContain('api?: FaltuApiClient');
    expect(source).toContain('const activeApi = opts.api ?? api');
    expect(source).toContain('nextApi = createApiClient({');
    expect(source).toContain('getToken: () => nextToken');
    expect(source).toContain('await load({ quiet: true, api: nextApi })');
  });

  it('settles order and inventory reads independently and scopes mutations to their source data', async () => {
    const source = await appSource;
    expect(source).toContain("settleRead(() => activeApi.listOrders({ limit: 200, sort: 'created_desc' }))");
    expect(source).toContain('settleRead(() => activeApi.listStoreInventory(sid))');
    expect(source).toContain("scope === 'orders' ? ordersReadAvailability");
    expect(source).toContain("scope === 'inventory' ? inventoryReadAvailability");
    expect(source).toContain("disabled={inventoryReadAvailability !== 'available' || degraded}");
    expect(source).toContain('Stock levels unavailable');
  });

  it('does not coerce malformed inventory quantities into zero-stock UI or absolute writes', async () => {
    const source = await appSource;
    expect(source).toContain('confirmedAvailableForProduct(snapshotAvailable, String(item.id), inventory)');
    expect(source).toContain("snapshotAvailable ? 'Stock data unavailable'");
    expect(source).toContain("confirmedAvailableForProduct(true, String(adjustTarget.id), inventory) === null");
    expect(source).toContain('Current stock is unavailable — refresh before adjusting');
    expect(source).toContain('No confirmed out-of-stock products');
    expect(source).not.toContain('?.available ?? 0');
    expect(source).toContain('summarizeInventoryStock(inventoryReadAvailability === \'available\', inventory, LOW_STOCK_QTY)');
    expect(source).toContain("stock.known && stock.unknownCount > 0");
    expect(source).toContain("label: 'stock values unavailable'");
  });

  it('loads older orders through stable cursor pages and rejects stale page results', async () => {
    const source = await appSource;
    expect(source).toContain("settleRead(() => activeApi.listStoreOrderPage({ limit: 200 }))");
    expect(source).toContain('api.listStoreOrderPage({ limit: 200, cursor })');
    expect(source).toContain('const cursor = ordersNextCursor');
    expect(source).toContain('setOrdersNextCursor(page.nextCursor)');
    expect(source).toContain('setOrdersCapped(page.hasMore)');
    expect(source).toContain('const seen = new Set(current.map((order) => String(order.id)))');
    expect(source).toContain('generation !== loadRequestId.current');
    expect(source).toContain('ListFooterComponent={ordersCapped ?');
    expect(source).toContain('Search and counts apply only to pages loaded so far.');
    expect(source).not.toContain('ordersNextOffset');
    expect(source).not.toContain('offset > 10_000');
  });

  it('uses the store-authorized uncapped daily report instead of summing loaded order cards', async () => {
    const source = await appSource;
    expect(source).toContain("settleRead(() => activeApi.getStoreReport(sid, 7))");
    expect(source).toContain("reportReadAvailability === 'loading'");
    expect(source).toContain('todayOpsSummary.revenuePaisa');
    expect(source).toContain('todayOpsSummary.delivered');
    expect(source).toContain('reportReadAvailability !== \'available\' || !todayOpsSummary');
    expect(source).not.toContain('summarizeOrders(orders.filter(');
    expect(source).not.toContain('todayStart');
    expect(source).not.toContain('todaySummary');
    expect(source).not.toContain('Daily totals are hidden while older order pages remain unloaded');
  });
});
