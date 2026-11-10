import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const mobile = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('restaurant mobile menu recovery', () => {
  it('does not turn a failed product read into an empty menu', () => {
    const start = mobile.indexOf('const result = await api.listStoreProducts(sid, { includeUnlisted: true });');
    const end = mobile.indexOf('const result = await api.listStoreRatings(sid, 10);', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const productRead = mobile.slice(start, end);
    expect(productRead).toContain('menuReadFailed = true;');
    expect(productRead).toContain('Menu unavailable: ${friendlyError(e)}');
    expect(productRead).not.toContain('setProducts([])');
  });

  it('keeps the menu error visible when the rest of the refresh succeeds', () => {
    expect(mobile).toContain('let menuReadFailed = false;');
    expect(mobile).toContain("if (!menuReadFailed) setSyncIssue('');");
  });

  it('clears account-owned catalog data before changing partner sessions', () => {
    const start = mobile.indexOf('const clearAccountSessionData = useCallback(() => {');
    const end = mobile.indexOf('\n  }, []);', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(mobile.slice(start, end)).toContain('setProducts([]);');
    expect(mobile).toContain('authGenerationRef.current += 1;\n      clearAccountSessionData();\n      setToken(t);');
  });
});
