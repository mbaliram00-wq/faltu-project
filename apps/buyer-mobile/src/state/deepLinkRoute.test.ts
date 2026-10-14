import { describe, it, expect } from 'vitest';
import { parseDeepLink, isValidId } from './deepLinkRoute';

describe('parseDeepLink', () => {
  it('reads the route from the authority of a custom-scheme link', () => {
    // PG-37 regression: host allowlist used to reject every faltu:// link
    expect(parseDeepLink('faltu://order/49dbe1ac-53aa-4339-986f-4c5a11c8725b')).toEqual({
      route: 'order',
      param: '49dbe1ac-53aa-4339-986f-4c5a11c8725b',
    });
    expect(parseDeepLink('faltu://product/prod-456')).toEqual({ route: 'product', param: 'prod-456' });
    expect(parseDeepLink('faltu://promo/WELCOME50')).toEqual({ route: 'promo', param: 'WELCOME50' });
    expect(parseDeepLink('faltu://search')).toEqual({ route: 'search' });
    expect(parseDeepLink('faltu://store/store-123')).toEqual({ route: 'store', param: 'store-123' });
    expect(parseDeepLink('https://faltu.com/store/49dbe1ac-53aa-4339-986f-4c5a11c8725b')).toEqual({
      route: 'store',
      param: '49dbe1ac-53aa-4339-986f-4c5a11c8725b',
    });
  });

  it('supports the triple-slash form where the route is the first path segment', () => {
    expect(parseDeepLink('faltu:///order/49dbe1ac-53aa-4339-986f-4c5a11c8725b')).toEqual({
      route: 'order',
      param: '49dbe1ac-53aa-4339-986f-4c5a11c8725b',
    });
  });

  it('accepts whitelisted https hosts and rejects others', () => {
    expect(parseDeepLink('https://faltu.com/order/49dbe1ac-53aa-4339-986f-4c5a11c8725b')).toEqual({
      route: 'order',
      param: '49dbe1ac-53aa-4339-986f-4c5a11c8725b',
    });
    expect(parseDeepLink('https://www.faltu.com/cart')).toEqual({ route: 'cart' });
    expect(parseDeepLink('https://evil.com/order/123')).toBeNull();
    expect(parseDeepLink('https://faltu.com.evil.com/order/123')).toBeNull();
  });

  it('rejects unknown routes, home, other schemes and malformed URLs', () => {
    expect(parseDeepLink('faltu://home')).toBeNull();
    expect(parseDeepLink('faltu://onboard-complete?token=x')).toBeNull();
    expect(parseDeepLink('https://faltu.com/')).toBeNull();
    expect(parseDeepLink('not a url')).toBeNull();
    expect(parseDeepLink('')).toBeNull();
  });

  it('keeps only the first param segment', () => {
    expect(parseDeepLink('faltu://order/abc/extra')).toEqual({ route: 'order', param: 'abc' });
  });
});

describe('isValidId', () => {
  it('accepts UUIDs and slugs', () => {
    expect(isValidId('49dbe1ac-53aa-4339-986f-4c5a11c8725b')).toBe(true);
    expect(isValidId('prod-456')).toBe(true);
  });

  it('rejects traversal and junk', () => {
    expect(isValidId('../etc/passwd')).toBe(false);
    expect(isValidId('')).toBe(false);
    expect(isValidId('a b')).toBe(false);
  });
});
