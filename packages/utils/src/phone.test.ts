import { describe, expect, it } from 'vitest';
import { toPhoneE164 } from './phone.js';

describe('toPhoneE164', () => {
  it('adds the +91 country code to a 10-digit number', () => {
    expect(toPhoneE164('9876543210')).toBe('+919876543210');
  });

  it('strips spaces, brackets and dashes', () => {
    expect(toPhoneE164(' 98765 43210 ')).toBe('+919876543210');
    expect(toPhoneE164('(98765) 432-10')).toBe('+919876543210');
  });

  it('keeps an explicit + prefix', () => {
    expect(toPhoneE164('+919876543210')).toBe('+919876543210');
  });

  it('rejects too short, too long and non-numeric input', () => {
    expect(toPhoneE164('12345')).toBeNull();
    expect(toPhoneE164('1234567890123456')).toBeNull();
    expect(toPhoneE164('call-me')).toBeNull();
    expect(toPhoneE164('')).toBeNull();
  });
});
