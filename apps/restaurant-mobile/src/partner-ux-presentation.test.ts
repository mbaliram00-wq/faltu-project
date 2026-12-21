// @vitest-environment node
// Source contracts; kitchen interaction and device layout need native acceptance.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const orders = source.slice(source.indexOf('const renderOrders ='), source.indexOf('const renderMenu ='));
const menu = source.slice(source.indexOf('const renderMenu ='), source.indexOf('const renderMore ='));
const cards = source.slice(source.indexOf('const renderOrderCard ='), source.indexOf('const renderHome ='));

describe('restaurant partner presentation', () => {
  it('uses outlet-scoped SLA consistently across delayed counts, filters and timers', () => {
    expect(source).toContain('orderSlaMinutes(o.storeId, storeId, store)');
    expect(source).toContain('delayTag(o.createdAt, orderSla(o), now)');
    expect(source).toContain('delayTag(o.createdAt, orderSla(o), nowMs)');
    expect(cards).toContain('const sla = orderSla(o);');
    expect(source).toContain('ctaTimer(priority, orderSla(priority), now)');
    expect(source).not.toContain('store?.slaMinutes ?? store?.etaMinutes');
  });
  it('pauses display-only countdowns while signed out or backgrounded', () => {
    const clock = source.slice(source.indexOf('function useNow('), source.indexOf('export default function App()'));
    expect(clock).toContain('if (!enabled) return;');
    expect(clock).toContain('setNow(Date.now());');
    expect(clock).toContain('return () => clearInterval(id);');
    expect(clock).toContain('[intervalMs, enabled]');
    expect(source).toContain('Boolean(token) && appActive);');
  });
  it('distinguishes order loading, failed sync, filtered and empty boards', () => {
    expect(orders).toContain('orderBoardEmptyState(boardReadState, loading || refreshing,');
    expect(orders).toContain("emptyState === 'loading'");
    expect(orders).toContain("emptyState === 'unavailable'");
    expect(orders).toContain("emptyState === 'filtered'");
    expect(orders).toContain("t(lang, 'orders.syncUnknown')");
    expect(orders).toContain("Boolean(search.trim()) || orderFilter !== 'all'");
    expect(orders).toContain("t(lang, 'orders.noOrders')");
    expect(orders).toContain("onPress={() => { setSearch(''); setOrderFilter('all'); }}");
  });
  it('clears search when reviewing new orders', () => {
    expect(orders).toContain("onPress={() => { setSearch(''); setOrderFilter('action'); }}");
    expect(orders).toContain("t(lang, 'orders.reviewHint')");
  });
  it('distinguishes filtered menu items, empty menu and unavailable sync', () => {
    expect(menu).toContain("t(lang, 'menu.syncUnknown')");
    expect(menu).toContain("t(lang, 'menu.outletMissing')");
    expect(menu).toContain('search.trim() || catFilter');
    expect(menu).toContain("t(lang, 'menu.noMatch')");
    expect(menu).toContain("onPress={() => { setSearch(''); setCatFilter(''); }}");
    expect(menu).toContain("t(lang, 'menu.addonsEmpty')");
  });
  it('preserves prep actions and exposes both cooking and no-cutlery instructions', () => {
    expect(cards).toContain("t(lang, 'card.noCutlery')");
    expect(cards).toContain("t(lang, 'card.cooking')");
    expect(cards).toContain("t(lang, 'card.prepPreset', { n: m })");
    expect(cards).toContain('minHeight: 48');
    expect(cards).toContain('onPress={() => confirmAccept(o)}');
    expect(cards).toContain('onPress={() => void issueHandover(id)}');
  });
  it('isolates history reads and distinguishes loading, failure and confirmed empty history', () => {
    const body = source.slice(source.indexOf('const loadTimeline ='), source.indexOf('const liveOrders ='));
    expect(body).toContain('generation !== authGenerationRef.current');
    expect(body).toContain('request === timelineRequestId.current');
    expect(body).toContain("setTimelineLoadState('loading')");
    expect(body).toContain("setTimelineLoadState('ready')");
    expect(body).toContain("setTimelineLoadState('error')");
    expect(source).toContain('timelineRequestId.current += 1;');
    expect(cards).toContain('clearTimeline();');
    expect(cards).toContain("timelineLoadState === 'ready' && timeline.length === 0");
    expect(cards).toContain("t(lang, 'card.timelineFailed')");
    expect(cards).toContain('onPress={() => void loadTimeline(id)}');
  });
  it('scopes dish add-on reads and editor mutation effects to the current editor', () => {
    const body = source.slice(source.indexOf('const fetchAddons ='), source.indexOf('const addAddon ='));
    expect(body).toContain('owner.pid !== pid');
    expect(body).toContain('owner.storeId !== storeId');
    expect(body).toContain('dishEditorRef.current === owner');
    expect(body).toContain('request === addonReadId.current');
    expect(body).toContain("setAddonsLoadState('loading')");
    expect(body).toContain("setAddonsLoadState('ready')");
    expect(body).toContain("setAddonsLoadState('error')");
    expect(source).toContain('addonReadId.current += 1;');
    expect(source).toContain('productsScopeRef.current = productsScope;\n          setLastLoadedAt(0);\n          retireMenu(true);\n          retireStoreControls(true);');
    expect(menu).toContain('dishEditorRef.current = { generation: loadGeneration, storeId, pid: String(p.id) }');
    expect(menu).toContain("addonsLoadState === 'ready' && productAddons.length === 0");
    expect(menu).toContain("t(lang, 'menu.dishAddonsFailed')");
    expect(source).toContain('owner.generation === authGenerationRef.current) closeDishEditor();');
  });
  it('invalidates the old board snapshot immediately on outlet selection changes', () => {
    const load = source.slice(source.indexOf('const load = useCallback('), source.indexOf('loadRef.current = load;'));
    expect(load).toContain('const boardVersion = boardVersionRef.current;');
    expect(load).toContain('generation === authGenerationRef.current && boardVersion === boardVersionRef.current');
    expect(load).toContain('if (isCurrentSession()) setLoading(false);');
    const picker = source.slice(source.indexOf('const currentScope = scopedOutletIds(myStores, outletSelectionRef.current);'));
    expect(picker).toContain('boardVersionRef.current += 1;');
    expect(picker).toContain('publishBoardRows([]);');
    expect(picker).toContain('setBusiness(null);');
    expect(picker).toContain('setRealCounts(null);');
    expect(picker).toContain('setLoading(true);');
    expect(source).toContain('if (currentBusiness()) setBusiness(result);');
  });
  it('shares range and per-resource request ownership across full and shortcut refreshes', () => {
    const load = source.slice(source.indexOf('const load = useCallback('), source.indexOf('loadRef.current = load;'));
    expect(load).toContain('rangeVersion === reportRangeVersion.current');
    expect(load).toContain('const days = reportDaysRef.current;');
    expect(load).toContain('void runScopedReportReads(batchCurrent, [');
    expect(load).toContain('reportFlight.current?.key !== key');
    expect(load).toContain('reportFlight.current === owner');
    expect(load).toContain('api.getStoreReport(sid, days)');
    expect(load).toContain('api.getStoreMetrics(sid, days)');
    expect(load).toContain('if (current()) setBusiness(result);');
    expect(load).toContain('if (current()) setReport(result);');
    expect(load).toContain('if (current()) setMetrics(result);');
    const shortcut = source.slice(source.indexOf('const pickReportDays ='), source.indexOf('const restockAll ='));
    expect(shortcut).toContain('++reportRangeVersion.current');
    expect(shortcut).toContain('storeRequest === reportRequestIds.current.store');
    expect(shortcut).toContain('metricsRequest === reportRequestIds.current.metrics');
    expect(shortcut).toContain('if (currentStore()) setReportRangeLoading(false);');
    expect(source).toContain('onPress={() => pickReportDays(reportDays)}');
    expect(source).toContain("'hub.reportUnavailable'");
  });
});

describe('kitchen board mutation reconciliation', () => {
  it('fences obsolete board reads and retains unconfirmed status until a fresh read', () => {
    const body = source.slice(source.indexOf('const load = useCallback('), source.indexOf('loadRef.current = load;'));
    expect(body).toContain('boardRevision === boardReadRevision.current && !kitchenFlight.current');
    expect(body).toContain("publishBoardState('confirmed')");
    expect(body).toContain("if (currentBoard() && !boardPublished) publishBoardState('unavailable')");
  });
  it('serializes kitchen mutations and retires obsolete confirmations', () => {
    const body = source.slice(source.indexOf('const canActOnBoard ='), source.indexOf('const loadRider ='));
    expect(body).toContain('boardRowsRef.current.includes(o)');
    expect(body).toContain('actionBoardVersion === boardVersionRef.current');
    expect(body).toContain('kitchenFlight.current === flight');
    expect(body).toContain("publishBoardState('unknown')");
    expect(body).toContain("void loadRef.current?.({ quiet: true })");
    expect(body.match(/await write\(\)/g)).toHaveLength(1);
    expect(source).toContain("runKitchen(o, `reject:");
    expect(source).toContain("runKitchen(o, `mac:");
  });
});

describe('restaurant store control reconciliation', () => {
  it('retires scope-owned category, intake and add-on operations', () => {
    expect(source).toContain('const retireStoreControls = useCallback');
    expect(source).toContain('retireStoreWrite(intakeFlight, resetScope)');
    expect(source).toContain('retireStoreWrite(addonFlight, resetScope)');
    expect(source).toContain('retireStoreWrite(categoryFlight, resetScope)');
    expect(source.match(/retireStoreControls\(true\);/g)).toHaveLength(2);
    expect(source.match(/retireStoreControls\(\);/g)).toHaveLength(3);
  });
  it('protects category timing endpoints and requires confirmed configuration', () => {
    expect(source).toContain('categoryRequest === categoryReadId.current && !categoryFlight.current');
    expect(source).toContain('categoryFlight.current || !categoryConfirmedRef.current');
    expect(source).toContain("(ownerForm[`cat-from:${name}`] ?? (typeof timings.from === 'string' ? timings.from : '')).trim()");
    expect(source).toContain("(ownerForm[`cat-to:${name}`] ?? (typeof timings.to === 'string' ? timings.to : '')).trim()");
    expect(source).toContain('categoryConfigs.some((cfg) => cfg.name === name)');
    expect(menu).toContain('disabled={!categoryConfirmed}');
  });
  it('requires current store metadata and fences stale intake reads', () => {
    expect(source).toContain('request === storeReadId.current && !intakeFlight.current');
    expect(source).toContain('store?.id !== storeId');
    expect(source).toContain('isCurrentStoreWrite(intakeFlight, owner)');
    expect(source).toContain('if (intakeFlight.current === owner) {');
    expect(source).toContain("t(lang, 'home.intakeUnknown')");
    expect(source).toContain('isOwnerRole && store && intakeAction(store.intakeMode)');
  });
  it('serializes dish add-on writes and requires reconciliation', () => {
    expect(source).toContain('addonFlight.current || addonConfirmedOwner.current !== owner');
    expect(source).toContain('const confirmed = await fetchAddons(pid, flight)');
    expect(menu).toContain("disabled={addonsLoadState !== 'ready'}");
    expect(source).toContain('if (current() && confirmed && message) say(message');
  });
});


describe('support inbox submission recovery', () => {
  it('serializes scoped mutations and marks uncertainty before dispatch', () => {
    const body = source.slice(source.indexOf('const runSupportMutation ='), source.indexOf('const openSupportCase ='));
    expect(body).toContain('!supportConfirmedRef.current || supportRetryRef.current || supportFlight.current');
    expect(body).toContain('supportReadId.current === writeRevision && supportFlight.current === owner');
    expect(body.indexOf("publishSupportRetry('refresh')")).toBeLessThan(body.indexOf('await write()'));
    expect(body).toContain('if (!current()) return;');
  });
  it('requires a current inbox read and explicit review before retry', () => {
    expect(source).toContain('supportRequest === supportReadId.current && !supportFlight.current');
    expect(source).toContain("if (retrySnapshot && supportRetryRef.current === retrySnapshot) publishSupportRetry('review');");
    expect(source).toContain("supportRetryRef.current !== 'review'");
    expect(source.match(/disabled=\{!supportConfirmed \|\| !!supportRetry \|\| !!supportBusy\}/g)).toHaveLength(3);
  });
  it('retires stale owners without clearing uncertainty on a temporary board refresh', () => {
    const body = source.slice(source.indexOf('const retireSupport ='), source.indexOf('const resetSupportScope ='));
    expect(body).not.toContain('supportFlight.current = null;');
    expect(body).toContain('supportReadId.current += 1;');
    expect(source).toContain("storeCasesScopeRef.current === scope) void loadRef.current?.({ quiet: true });");
    expect(body).not.toContain('publishSupportRetry(null)');
    expect(source).toContain("f[key] === submitted ? { ...f, [key]: '' } : f");
  });
});


describe('operational recovery accessibility', () => {
  it('does not label an unconfirmed empty inbox as an empty history', () => {
    expect(source).toContain('!supportConfirmed && storeCases.length === 0');
    expect(source).toContain("'support.checking'");
    expect(source).toContain('accessibilityState={{ selected: supportCaseFilter === filter.id }}');
    expect(source).toContain("accessibilityState={{ selected: (ownerForm['case-topic'] ?? 'orders') === topic.id }}");
    expect(source).toContain('accessibilityLiveRegion="polite"');
  });
  it('uses explicit menu availability labels and a category-specific recovery message', () => {
    expect(menu).toContain("t(lang, 'menu.hideDishLabel', { name: p.name })");
    expect(menu).toContain("t(lang, 'menu.restoreAllLabel', { n: hiddenCount })");
    expect(menu).toContain("t(lang, 'menu.categoryUnknown')");
  });
});


describe('same-scope store control write retirement', () => {
  it('blocks obsolete category and intake publication while retaining in-flight ownership', () => {
    expect(source).toContain('isCurrentStoreWrite(categoryFlight, owner)');
    expect(source).toContain('isCurrentStoreWrite(intakeFlight, owner)');
    expect(source).toContain('scope === productsScopeRef.current && !categoryConfirmedRef.current');
    expect(source).toContain("if (next.id !== storeId) throw new Error('Intake response outlet mismatch')");
  });
  it('rejects retired add-on reconciliation and draft clearing', () => {
    expect(source).toContain('(!mutationOwner || isCurrentStoreWrite(addonFlight, mutationOwner))');
    expect(source).toContain('isCurrentStoreWrite(addonFlight, flight)');
    const body = source.slice(source.indexOf('const addAddon ='), source.indexOf('const deleteProductAddon ='));
    expect(body).toContain('async (current) =>');
    expect(body).toContain('if (current()) {');
    expect(source).toContain('if (addonFlight.current === flight) {');
  });
});


describe('rider read reconciliation', () => {
  it('fences expanded-order reads by request, account, board and snapshot identity', () => {
    const body = source.slice(source.indexOf('const loadRider ='), source.indexOf('const confirmMac ='));
    expect(body).toContain('request === riderReadId.current && expandedRef.current === orderId');
    expect(body).toContain('scope === productsScopeRef.current');
    expect(body).toContain("boardReadStateRef.current === 'confirmed' && key === riderOrderKey(boardRowsRef.current, orderId)");
    expect(body).toContain('readScopedRider(orderId, current');
    expect(source).toContain("if (state !== 'confirmed') retireRiderRead();");
    expect(source).toContain('nextKey !== riderOrderKey(boardRowsRef.current, selected)');
  });
  it('refreshes current expanded rows and exposes unavailable/retry instead of false no-rider', () => {
    expect(source).toContain("tab !== 'orders' || boardReadState !== 'confirmed'");
    expect(source).toContain("if (ri === 'error' || !ri) return t(lang, 'card.riderUnavailable');");
    expect(cards).toContain('onPress={() => void loadRider(id)}');
    expect(cards).toContain('expandedRef.current = next;');
  });
});
