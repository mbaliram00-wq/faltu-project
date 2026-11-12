import { describe, expect, it } from 'vitest';
import { resolveApiBaseUrl } from './apiBaseUrl';

describe('resolveApiBaseUrl', () => {
  it('uses localhost only for development when the variable is absent', () => {
    expect(resolveApiBaseUrl(undefined, true)).toBe('http://localhost:3000');
    expect(resolveApiBaseUrl('  ', true)).toBe('http://localhost:3000');
  });

  it('fails closed when a non-development build has no API URL', () => {
    expect(() => resolveApiBaseUrl(undefined, false))
      .toThrow(/required for non-development/);
  });

  it('accepts an HTTPS API URL for non-development builds', () => {
    expect(resolveApiBaseUrl('https://api.faltu.com/', false))
      .toBe('https://api.faltu.com');
  });

  it('rejects HTTP and loopback URLs for non-development builds', () => {
    expect(() => resolveApiBaseUrl('http://api.faltu.com', false))
      .toThrow(/public HTTPS/);
    expect(() => resolveApiBaseUrl('https://localhost:3000', false))
      .toThrow(/public HTTPS/);
    expect(() => resolveApiBaseUrl('https://127.0.0.1:3000', false))
      .toThrow(/public HTTPS/);
  });

  it('rejects malformed, unsupported and credential-bearing URLs', () => {
    expect(() => resolveApiBaseUrl('api.faltu.com', true)).toThrow(/absolute HTTP\(S\)/);
    expect(() => resolveApiBaseUrl('ftp://api.faltu.com', true)).toThrow(/HTTP or HTTPS/);
    expect(() => resolveApiBaseUrl('https://user:pass@api.faltu.com', true))
      .toThrow(/credentials/);
    expect(() => resolveApiBaseUrl('https://api.faltu.com?token=secret', true))
      .toThrow(/query string/);
  });

  it('allows explicit non-loopback HTTP only in development', () => {
    expect(resolveApiBaseUrl('http://192.168.1.10:3000', true))
      .toBe('http://192.168.1.10:3000');
  });
});
