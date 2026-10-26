import { describe, expect, it } from 'vitest';
import { safeNextPath } from './login-otp.js';

describe('safeNextPath', () => {
  it('keeps a same-origin path and rejects open redirects', () => {
    expect(safeNextPath('/orders/abc?x=1')).toBe('/orders/abc?x=1');
    expect(safeNextPath('https://evil.example/phish')).toBe('/');
    expect(safeNextPath('//evil.example')).toBe('/');
    expect(safeNextPath('/\\evil')).toBe('/');
    expect(safeNextPath(null)).toBe('/');
    expect(safeNextPath('orders')).toBe('/');
  });
});
