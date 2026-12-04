// @vitest-environment node
// Source-contract regression tests: Grocery store menu searches must be latest-request-wins.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './StoreDetailScreen.tsx'), 'utf8');

describe('grocery store menu request ordering', () => {
  it('allocates a monotonically increasing request id for each menu query', () => {
    expect(source).toContain('const menuRequestIdRef = useRef(0)');
    expect(source).toContain('const requestId = ++menuRequestIdRef.current');
  });

  it('ignores stale successful responses before updating products and categories', () => {
    expect(source).toContain('if (requestId !== menuRequestIdRef.current) return;');
    expect(source.indexOf('if (requestId !== menuRequestIdRef.current) return;'))
      .toBeLessThan(source.indexOf('setProducts(r.products ?? [])'));
  });

  it('does not let an older failed request replace the latest query error state', () => {
    expect(source).toContain('if (requestId === menuRequestIdRef.current) setMenuError(errorMessage(e));');
  });
});
