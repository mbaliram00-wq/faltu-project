import { describe, expect, it } from 'vitest';
import { jwtSubject } from './jwtSubject';

function base64url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

describe('jwtSubject', () => {
  it('extracts a stable UUID subject from a JWT payload', () => {
    const payload = base64url(JSON.stringify({
      sub: '11111111-1111-4111-8111-111111111111',
      role: 'buyer',
      exp: 2_000_000_000,
    }));
    expect(jwtSubject(`header.${payload}.signature')).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('returns null for absent, malformed or non-UUID subjects', () => {
    expect(jwtSubject(null)).toBeNull();
    expect(jwtSubject('not-a-jwt')).toBeNull();
    expect(jwtSubject('header.***.signature')).toBeNull();
    expect(jwtSubject(`header.${base64url(JSON.stringify({ sub: 'not-a-user-id' }))}.signature')).toBeNull();
  });
});
