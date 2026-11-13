import { describe, expect, it } from 'vitest';
import { resolveApiBaseUrl } from './apiBaseUrl';

describe('resolveApiBaseUrl', () => {
  it('uses localhost only in development when the URL is missing', () => {
    expect(resolveApiBaseUrl(undefined, true)).toBe('http://localhost:3000');
    expect(resolveApiBaseUrl('  ', true)).toBe('http://localhost:3000');
  });

  it('fails closed when a release URL is missing', () => {
    expect(() => resolveApiBaseUrl(undefined, false)).toThrow(/required for buyer release builds/);
  });

  it('requires HTTPS for release builds and rejects loopback', () => {
    expect(() => resolveApiBaseUrl('http://api.faltu.com', false)).toThrow(/require an HTTPS/);
    expect(() => resolveApiBaseUrl('https://localhost:3000', false)).toThrow(/loopback/);
    expect(() => resolveApiBaseUrl('https://127.10.0.1:3000', false)).toThrow(/loopback/);
    expect(resolveApiBaseUrl('  https://api.faltu.com/  ', false)).toBe('https://api.faltu.com');
  });

  it('allows explicit HTTP localhost targets in development', () => {
    expect(resolveApiBaseUrl('http://10.0.2.2:3000', true)).toBe('http://10.0.2.2:3000');
    expect(resolveApiBaseUrl('https://staging.faltu.test', true)).toBe('https://staging.faltu.test');
  });

  it('rejects malformed and non-HTTP protocols', () => {
    expect(() => resolveApiBaseUrl('not-a-url', true)).toThrow(/absolute HTTP/);
    expect(() => resolveApiBaseUrl('file:///etc/passwd', true)).toThrow(/HTTP or HTTPS/);
  });
});
