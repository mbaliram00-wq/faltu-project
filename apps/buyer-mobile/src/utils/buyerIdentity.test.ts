import { describe, expect, it } from 'vitest';
import { buyerIdFromAccessToken, cartCacheKeyForBuyer, pendingOrderKeyForBuyer } from './buyerIdentity';

function tokenFor(payload: Record<string, unknown>): string {
  const value = JSON.stringify(payload);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let encoded = '';
  for (let i = 0; i < value.length; i += 3) {
    const a = value.charCodeAt(i);
    const b = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
    const c = i + 2 < value.length ? value.charCodeAt(i + 2) : 0;
    encoded += alphabet[a >> 2];
    encoded += alphabet[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < value.length) encoded += alphabet[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < value.length) encoded += alphabet[c & 63];
  }
  const base64Url = encoded.replace(/=/g, '').replace(/\\+/g, '-').replace(/\\//g, '_');
  return 'header.' + base64Url + '.signature';
}

describe('buyerIdFromAccessToken', () => {
  it('extracts the JWT subject for local storage scoping', () => {
    expect(buyerIdFromAccessToken(tokenFor({ sub: 'buyer-123', role: 'buyer' }))).toBe('buyer-123');
  });

  it('returns null for missing, malformed, or subject-less tokens', () => {
    expect(buyerIdFromAccessToken(null)).toBeNull();
    expect(buyerIdFromAccessToken('not-a-jwt')).toBeNull();
    expect(buyerIdFromAccessToken(tokenFor({ role: 'buyer' }))).toBeNull();
    expect(buyerIdFromAccessToken(tokenFor({ sub: 123 }))).toBeNull();
  });
});

describe('buyer-owned storage keys', () => {
  it('isolates carts and pending orders by stable buyer id', () => {
    expect(cartCacheKeyForBuyer('buyer-a')).not.toBe(cartCacheKeyForBuyer('buyer-b'));
    expect(pendingOrderKeyForBuyer('buyer-a')).not.toBe(pendingOrderKeyForBuyer('buyer-b'));
    expect(cartCacheKeyForBuyer('buyer-a')).toBe(cartCacheKeyForBuyer('buyer-a'));
  });
});
