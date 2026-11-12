import { describe, expect, it } from 'vitest';
import { buyerIdFromAccessToken } from './buyerIdentity';

function tokenFor(payload: Record<string, unknown>): string {
  const encoded = btoa(JSON.stringify(payload))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return 'header.' + encoded + '.signature';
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
