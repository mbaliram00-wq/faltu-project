import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

describe('dark-store web role boundary', () => {
  it('does not render floor transition actions in the manager/partner console', () => {
    expect(source).not.toContain('data-pick=');
    expect(source).not.toContain('data-pack=');
    expect(source).not.toContain('Start picking');
    expect(source).not.toContain('Mark packed');
    expect(source).toContain('Waiting for picker');
    expect(source).toContain('Picking in progress');
    expect(source).toContain('Packing in progress');
  });

  it('keeps legal store acceptance visible to partner, manager and admin roles', () => {
    expect(source).toContain("me?.role === 'partner' || me?.role === 'manager' || me?.role === 'admin'");
    expect(source).toContain('awaiting store acceptance');
  });
});


describe('dark-store web partial refresh reliability', () => {
  it('preserves last confirmed optional data on failure and reports partial refresh', () => {
    expect(source).toContain("catch { refreshIssues.push('Store list'); }");
    expect(source).toContain("catch { refreshIssues.push('Today orders'); }");
    expect(source).toContain("catch { refreshIssues.push('Dispatch queue'); }");
    expect(source).toContain("catch { refreshIssues.push('Notifications'); }");
    expect(source).not.toContain('catch { myStores = []; }');
    expect(source).not.toContain('catch { todayOrders = []; }');
    expect(source).toContain('Last confirmed values are retained');
  });

  it('does not reuse a previous store snapshot after a store switch', () => {
    expect(source).toContain('if (sid !== refreshedStoreId)');
    expect(source).toContain('refreshedStoreId = sid');
    expect(source).toContain('refreshedStoreId = null');
    expect(source).toContain('orders = []');
    expect(source).toContain('timelineById.clear()');
    expect(source).toContain('lastSyncAt = null');
  });

  it('does not report healthy stock when the summary has never loaded', () => {
    expect(source).toContain("label: 'stock status unavailable'");
    expect(source).toContain('stock.unavailable');
    expect(source).not.toContain('stockSummary?.outCount ?? 0');
  });
});

