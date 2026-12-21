// Source-grep test only (reads RestaurantDetailScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './RestaurantDetailScreen.tsx'), 'utf8');

describe('restaurant menu refresh reliability', () => {
  it('allows only the newest store and menu reads to publish results', () => {
    expect(source).toContain('const storeRequestIdRef = useRef(0);');
    expect(source).toContain('const menuRequestIdRef = useRef(0);');
    expect(source).toContain('if (requestId !== storeRequestIdRef.current) return;');
    expect(source).toContain('if (requestId !== menuRequestIdRef.current) return;');
    expect(source).toContain('if (requestId === menuRequestIdRef.current) setMenuRefreshing(false);');
  });

  it('clears outlet-scoped content and invalidates pending requests when the route changes', () => {
    const start = source.indexOf('// A route can be reused for another restaurant.');
    const end = source.indexOf('const retryMenu = useCallback', start);
    const effect = source.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(effect).toContain('setStore(null);');
    expect(effect).toContain('setProducts([]);');
    expect(effect).toContain('setCategories([]);');
    expect(effect).toContain('screenRequestIdRef.current += 1;');
    expect(effect).toContain('storeRequestIdRef.current += 1;');
    expect(effect).toContain('menuRequestIdRef.current += 1;');
  });

  it('keeps the last successful menu visible but disables quick-add after a failed refresh', () => {
    expect(source).toContain('Keep the last successful snapshot visible, but mark it stale');
    expect(source).toContain('menuError && products.length > 0');
    expect(source).toContain('orderable={canAddItems && !menuError && !menuRefreshing}');
    expect(source).toContain('restaurant-menu-stale-warning');
    expect(source).toContain('restaurant-menu-retry');
  });

  it('provides a refresh state and retries the current menu query', () => {
    expect(source).toContain('restaurant-menu-refreshing');
    expect(source).toContain('const retryMenu = useCallback(() => {');
    expect(source).toContain('onCTA={retryMenu}');
    expect(source).toContain('if (requestId === screenRequestIdRef.current) setLoading(false);');
  });
});
