// @vitest-environment node
// Source contracts, not native interaction tests.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const orders = source.slice(source.indexOf('const renderOrders ='), source.indexOf('const renderOrderDetail ='));
const inventory = source.slice(source.indexOf('const renderInventory ='));
describe('dark-store recovery presentation', () => {
  it('exposes retry and clears all order filters from empty results', () => {
    expect(orders).toContain('loading || refreshing ?');
    expect(orders).toContain("ordersReadAvailability === 'unavailable'");
    expect(orders).toContain("t(locale, 'retry')");
    expect(orders).toContain("setSearch(''); setOrderView(''); setStatusFilter('');");
  });
  it('keeps manual barcode entry available even without a scan', () => {
    expect(inventory).not.toContain('{scanBarcode || scanResult || scanHit ? (');
    expect(inventory).toContain('testID="inv-barcode"');
    expect(inventory).toContain('disabled={!scanBarcode.trim()}');
    expect(inventory).toContain("if (permission.granted) setCameraOn(true);");
    expect(inventory).toContain("t(locale, 'cameraFailed')");
  });
  it('preserves confirmed-stock gating and allows filter reset', () => {
    expect(inventory).toContain("disabled={inventoryReadAvailability !== 'available'}");
    expect(inventory).toContain("setProductQuery(''); setStockFilter('all');");
    expect(inventory).toContain('minHeight: 48');
  });
  it('isolates order timeline reads from order detail and store changes', () => {
    const detail = source.slice(source.indexOf('const openTimeline ='), source.indexOf('const dispatchOrder ='));
    expect(detail).toContain('detailGeneration !== detailScopeRef.current');
    expect(detail).toContain('request === timelineRequestId.current');
    expect(detail).toContain('if (current()) setTimeline(result);');
    expect(detail).toContain('if (current()) setTimelineLoading(false);');
    expect(source).toContain('detailScopeRef.current += 1;');
    expect(source).toContain('timelineRequestId.current += 1;');
    expect(source).toContain('onPress={closeOrderDetail}');
    expect(source).toContain("t(locale, 'timelineFailed')");
    expect(source).toContain("t(locale, 'timelineEmpty')");
    expect(source).toContain('onPress={() => void openTimeline(o)}');
  });
  it('scopes replacement reads and submissions to the current order detail and candidate request', () => {
    const body = source.slice(source.indexOf('const loadSubs ='), source.indexOf('const autoAssign ='));
    expect(body).toContain('request === candidateRequestId.current');
    expect(body).toContain('owner.request !== request');
    expect(body).toContain('!owner.ids.has(substituteProductId)');
    expect(body).toContain('substitutionPendingRef.current = flight');
    expect(body).toContain('if (currentDetail()) {');
    expect(body).toContain('if (!currentScope()) return;');
    expect(body).toContain('substitutionPendingRef.current === flight');
    expect(source).toContain('detailOrderRef.current = String(o.id);');
    expect(source).toContain('c.productId, candidateVersion)');
    expect(source).toContain("t(locale, 'subCandidatesFailed')");
  });
  it('uses shared stock read ownership and separates store scope from refresh generation', () => {
    const load = source.slice(source.indexOf('const load = useCallback('), source.indexOf('const loadMoreOrders ='));
    const restock = source.slice(source.indexOf('const restock ='), source.indexOf('const markRead ='));
    expect(load).toContain('const inventoryRequest = ++inventoryReadId.current;');
    expect(load).toContain('requestId === loadRequestId.current && inventoryRequest === inventoryReadId.current');
    expect(load).toContain('if (currentInventory()) {');
    expect(restock).toContain('const currentScope = () => scopeGeneration === detailScopeRef.current;');
    expect(restock).toContain('const inventoryRequest = ++inventoryReadId.current;');
    expect(restock).toContain('const currentRead = () => currentScope() && inventoryRequest === inventoryReadId.current;');
    expect(restock).not.toContain('requestGeneration !== loadRequestId.current');
    expect(inventory).toContain('stockScopeGeneration !== detailScopeRef.current || requestGeneration !== loadRequestId.current');
    expect(inventory).toContain('if (stockScopeGeneration !== detailScopeRef.current)');
    expect(restock).toContain('api.restockInventory(sid, productId, qty, { idempotencyKey })');
    expect(inventory).toContain('api.postInventoryCount(sid, lines, { idempotencyKey })');
  });
  it('serializes operational mutations and fences stale completions', () => {
    const runner = source.slice(source.indexOf('const run = useCallback('), source.indexOf('const accept ='));
    expect(runner).toContain('if (detailGeneration !== detailScopeRef.current) return;');
    expect(runner).toContain('if (storeSwitchPendingRef.current || mutationPendingRef.current || substitutionPendingRef.current)');
    expect(runner).toContain('mutationPendingRef.current = flight');
    expect(runner).toContain('const message = await fn(current);');
    expect(runner).toContain("if (current() && message) say(message, 'success');");
    expect(runner).toContain('if (mutationPendingRef.current === flight)');
    expect(source).toContain('mutationPendingRef.current || substitutionPendingRef.current || !owner');
    expect(source).toContain("await api.getFlag('pickup_handover_verification');\n      if (!current()) return '';");
    expect(source).toContain("await api.issuePickupHandover(id);\n      if (!current()) return '';");
    expect(source).toContain('detailOrderRef.current === id && timelineRequestId.current === detail) closeOrderDetail();');
  });
  it('coalesces store switches and rejects old scope refreshes and UI expiry callbacks', () => {
    const switcher = source.slice(source.indexOf('const switchToStore ='), source.indexOf('useEffect(() =>', source.indexOf('const switchToStore =')));
    expect(switcher).toContain('detailGeneration !== detailScopeRef.current || storeSwitchPendingRef.current');
    expect(switcher).toContain('storeSwitchPendingRef.current = flight');
    expect(switcher).toContain('const r = await api.switchStore(sid);\n        if (!current()) return;');
    expect(switcher).toContain('generation = ++detailScopeRef.current;');
    expect(switcher).toContain('scopeGeneration: generation');
    expect(switcher).toContain('if (storeSwitchPendingRef.current === flight)');
    expect(source).toContain('generation !== detailScopeRef.current || (storeSwitchPendingRef.current && !opts.api)');
    expect(source).toContain('if (!token || detailGeneration !== detailScopeRef.current) return;');
    expect(source).toContain('loading={switchingStore === s.id}');
  });
  it('isolates profile and notification preferences from account and outlet changes', () => {
    const settings = source.slice(source.indexOf('const loadNotifPrefs ='), source.indexOf('/* ── Auth gate'));
    expect(settings).toContain('request === notifReadId.current');
    expect(settings).toContain('detailGeneration !== detailScopeRef.current');
    expect(settings).toContain('settingsWriteRef.current === flight');
    expect(settings).toContain('profileRevision.current += 1;');
    expect(settings).toContain('notifReadId.current += 1;');
    expect(settings).toContain('if (current()) setNotifError(true);');
    expect(source).toContain('resetAccountSettings();');
    expect(source).toContain('!profileWriteInProgress && profileRevision.current === profileRead');
    expect(source).toContain('onPress={() => void loadNotifPrefs()}');
    expect(source).toContain("t(locale, 'notifPrefsFailed')");
  });
});

describe('substitution detail retirement', () => {
  it('retires stale detail on either outcome and refreshes only the owning session', () => {
    const body = source.slice(source.indexOf('const applySub ='), source.indexOf('const autoAssign ='));
    expect(body.match(/closeOrderDetail\(\);/g)).toHaveLength(2);
    expect(body).not.toContain('setSelected(updated)');
    expect(body).toContain('recordedReplacement(e)');
    expect(body).toContain("if (currentScope() && substitutionPendingRef.current === flight) {\n          await load({ quiet: true });");
    expect(body.match(/api\.substituteOrderItem\(/g)).toHaveLength(1);
    expect(body).toContain("setOrdersReadAvailability('unavailable')");
    expect(body).toContain("say(t(locale, 'refreshFailed'), 'warning')");
    expect(source).toContain("t(locale, 'subTotalUnchanged')");
    const detail = source.slice(source.indexOf('const openTimeline ='), source.indexOf('const dispatchOrder ='));
    expect(detail).toContain('detailGeneration !== detailScopeRef.current || substitutionPendingRef.current');
  });
});
