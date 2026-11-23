import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

describe('dark-store web partial refresh and role accuracy', () => {
  it('shows only backend-authorized store roles the store acceptance action in both dashboard and order detail', () => {
    // The server refuses a grocery-store partner STORE_ACCEPTED
    // ("Dark store has no kitchen accept"); manager and admin are authorized.
    const gates = source.split("me?.role === 'manager' || me?.role === 'admin'").length - 1;
    expect(gates).toBeGreaterThanOrEqual(2);
    expect(source).not.toContain("me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin'");

  });
  it('blocks operational mutations while a partial refresh leaves section data stale', () => {
    expect(source).toContain('function refreshActionsBlocked(): boolean');
    expect(source).toContain("return loading || loadFailed || refreshActionsBlocked() ? ' disabled' : '';");
    expect(source).toContain("if (issue === 'Store list' && me?.role !== 'partner') return false;");
    // The dedicated acceptance queue drives the action, not the filtered summary.
    expect(source).toContain("waiting.length === 0 || loading || loadFailed || refreshActionsBlocked()");
    expect(source).toContain("summary.readyToDispatch === 0 || loading || loadFailed || refreshActionsBlocked()");
  });
  it('keeps last-confirmed data when optional reads fail', () => {
    expect(source).toContain("catch { refreshIssues.push('Dispatch queue'); }");
    expect(source).toContain('Last confirmed values are retained');
    expect(source).not.toContain('catch { todayOrders = []; }');
  });
  it('does not report healthy stock before a successful summary', () => {
    expect(source).toContain("label: 'stock status unavailable'");
    expect(source).toContain('stock.unavailable');
    expect(source).not.toContain('stockSummary?.outCount ?? 0');
  });
  it('clears store-scoped snapshots on store switch', () => {
    expect(source).toContain('if (sid !== refreshedStoreId)');
    expect(source).toContain('timelineById.clear()');
    expect(source).toContain('lastSyncAt = null');
  });
});
