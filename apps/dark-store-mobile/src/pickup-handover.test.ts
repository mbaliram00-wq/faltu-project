import { describe, expect, it } from 'vitest';
import { isPickupHandoverDisplayCodeActive } from './pickup-handover.js';

describe('isPickupHandoverDisplayCodeActive', () => {
  const code = { code: 'ABC123', expiresAt: '2026-10-31T10:10:00.000Z' };
  const expiry = Date.parse(code.expiresAt);

  it('shows a valid code before the server-provided expiry', () => {
    expect(isPickupHandoverDisplayCodeActive(code, expiry - 1)).toBe(true);
  });

  it('hides a code at and after expiry', () => {
    expect(isPickupHandoverDisplayCodeActive(code, expiry)).toBe(false);
    expect(isPickupHandoverDisplayCodeActive(code, expiry + 1)).toBe(false);
  });

  it('fails closed for missing, blank or malformed codes', () => {
    expect(isPickupHandoverDisplayCodeActive(null, expiry - 1)).toBe(false);
    expect(isPickupHandoverDisplayCodeActive({ code: ' ', expiresAt: code.expiresAt }, expiry - 1)).toBe(false);
    expect(isPickupHandoverDisplayCodeActive({ code: 'ABC123', expiresAt: 'not-a-date' }, expiry - 1)).toBe(false);
  });
});
