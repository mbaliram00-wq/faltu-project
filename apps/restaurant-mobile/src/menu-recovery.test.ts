import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const mobile = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('restaurant mobile menu recovery', () => {
  it('preserves the current account/outlet menu when its refresh fails', () => {
    expect(mobile).toContain('const productsScopeRef = useRef');
    expect(mobile).toContain('productsScopeRef.current !== productsScope');
    expect(mobile).toContain('let menuReadFailed = false;');
    expect(mobile).toContain('menuReadFailed = true;');
    expect(mobile).toContain('Menu unavailable: ${friendlyError(e)}');
    expect(mobile).not.toContain('setProducts([]);\n          }\n          try {\n            const result = await api.listStoreRatings');
  });

  it('does not clear the menu sync warning when unrelated refreshes succeed', () => {
    expect(mobile).toContain("if (boardPublished && currentBoard() && !menuReadFailed && (!sid || menuConfirmedRef.current)) setSyncIssue('');");
    expect(mobile).toContain("publishBoardState('confirmed');\n          setLastLoadedAt(Date.now());");
  });

  it('clears cached products when the authenticated account changes', () => {
    const start = mobile.indexOf('const clearAccountSessionData = useCallback(() => {');
    const end = mobile.indexOf('\n  const api = useMemo(', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(mobile.slice(start, end)).toContain('setProducts([]);');
    expect(mobile.slice(start, end)).toContain("productsScopeRef.current = '';");
  });
});

describe('menu availability lifecycle wiring', () => {
  it('invalidates old reads and gates repeated availability mutations until reconciliation', () => {
    expect(mobile).toContain('menuRequest === menuReadId.current && !menuFlight.current');
    expect(mobile).toContain('menuFlight.current || !menuConfirmedRef.current');
    expect(mobile).toContain('menuReadId.current += 1;');
    expect(mobile).toContain('confirmMenu(false);');
    expect(mobile).toContain('if (current() && menuConfirmedRef.current && message) say(message');
    const batch = mobile.slice(mobile.indexOf('const restockAll ='), mobile.indexOf('const toggleIntake ='));
    expect(batch).toContain("if (!completed) return '';");
    expect(batch).toContain('restockMenuBatch(ids, current, (id) => api.patchProduct(id, { listed: true }))');
  });
});

describe('catalog mutation coordination wiring', () => {
  it('does not supersede the mutation confirmation with a background catalog read', () => {
    expect(mobile).toContain('const menuRequest = menuFlight.current ? null : ++menuReadId.current;');
    expect(mobile).toContain('menuRequest === null ? null : await api.listStoreProducts');
  });
  it('coordinates product creation, editing and variant creation with availability writes', () => {
    expect(mobile).toContain("runAvailability('add-dish', async (current) =>");
    expect(mobile).toContain('runAvailability(`edit:${String(p.id)}`, async (current) =>');
    expect(mobile).toContain('runAvailability(`variant-add:${String(p.id)}`, async (current) =>');
  });
});


describe('menu retirement wiring', () => {
  it('preserves pending writes on same-scope retirement and fences publication', () => {
    expect(mobile).toContain('retireStoreWrite(menuFlight, resetScope)');
    expect(mobile).toContain('isCurrentStoreWrite(menuFlight, owner)');
    expect(mobile.match(/retireMenu\(true\);/g)).toHaveLength(2);
    expect(mobile.match(/retireMenu\(\);/g)).toHaveLength(3);
    expect(mobile).toContain('if (menuFlight.current === owner) {');
  });
});


describe('offline read recovery wiring', () => {
  it('does not clear synchronization warnings on transport reconnect', () => {
    const socket = mobile.slice(mobile.indexOf('const liveRef ='), mobile.indexOf("void AsyncStorage.getItem(ALERTS_KEY)"));
    expect(socket).toContain('createForegroundReadGate(foreground,');
    expect(socket).toContain('onEvent: () => gate.signal()');
    expect(socket).toContain('setInterval(() => gate.signal(), 60_000)');
    expect(socket).toContain("gate.setActive(s === 'active')");
    expect(socket).toContain('gate.stop();');
    expect(socket).not.toContain("setSyncIssue('')");
  });
  it('keeps a queued manual refresh pending until the loader drains', () => {
    const refresh = mobile.slice(mobile.indexOf('const onRefresh ='), mobile.indexOf('const run ='));
    expect(refresh).toContain('setRefreshing(true)');
    expect(refresh).not.toContain('.finally(');
    const loader = mobile.slice(mobile.indexOf('const load = useCallback('), mobile.indexOf('loadRef.current = load;'));
    expect(loader).toContain("} else if (isCurrentSession()) {\n          setRefreshing(false);");
  });
});
