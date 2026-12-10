import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const mobile = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const web = readFileSync(new URL('../../restaurant-web/src/main.ts', import.meta.url), 'utf8');

describe('restaurant partner menu failure states', () => {
  it('preserves the mobile catalog and reports a failed product read', () => {
    const productReadStart = mobile.indexOf('const result = menuRequest === null ? null : await api.listStoreProducts(sid, { includeUnlisted: true });');
    const productReadEnd = mobile.indexOf('const result = await api.listStoreRatings(sid, 10);', productReadStart);
    expect(productReadStart).toBeGreaterThanOrEqual(0);
    expect(productReadEnd).toBeGreaterThan(productReadStart);
    const productReadBlock = mobile.slice(productReadStart, productReadEnd);
    expect(productReadBlock).toContain('Menu unavailable: ${friendlyError(e)}');
    expect(productReadBlock).not.toContain('setProducts([])');
  });

  it('keeps the last confirmed web catalog when a menu reload fails', () => {
    expect(web).toContain('A failed read is not an empty menu');
    expect(web).toContain('menuLoadError = friendlyError(e);');
    expect(web).toContain('throw e;');
  });

  it('always releases the web menu mutation loading state after failure', () => {
    expect(web).toContain('Category change was not confirmed: ${friendlyError(e)}');
    expect(web).toContain('Timing change was not confirmed: ${friendlyError(e)}');
    expect(web).toContain('Menu update was not confirmed: ${friendlyError(e)}');
    expect(web).toContain('finally {\n    loading = false;\n    render();\n  }');
  });

  it('does not present settlement summaries as itemised financial statements', () => {
    expect(web).toContain('Account-wide weekly statements');
    expect(web).toContain('Net payable is not proof of bank credit');
    expect(web).toContain('itemised fee/tax adjustments are not available in this view');
    expect(web).toContain('This is not confirmation that no payout is due');
  });
});


describe('restaurant partner outlet-scope safety', () => {
  it('does not fall back to an unscoped order query when outlet access cannot be verified', () => {
    const hidden = mobile.indexOf('Outlet access could not be verified');
    const orderRead = mobile.indexOf('const all = await api.listOrders', hidden);
    expect(hidden).toBeGreaterThan(-1);
    expect(orderRead).toBeGreaterThan(hidden);
    expect(mobile.slice(hidden, orderRead)).toContain('return;');
    expect(mobile).toContain("const boardScope = u.role === 'partner' ? scope : undefined;");
    expect(mobile).toContain('const selectedScope = scopedOutletIds(outlets, outletSelectionRef.current);');
    expect(mobile).toContain('const scope = selectedScope.length > 0 ? selectedScope : outlets.map((outlet) => outlet.id);');
    expect(mobile).toContain("if (u.role === 'partner' && scope.length === 0)");
  });
});
