import { describe, expect, it } from 'vitest';
import { isValidEmail } from './email';

describe('isValidEmail', () => {
  it('accepts empty and normal emails', () => {
    expect(isValidEmail('')).toBe(true);
    expect(isValidEmail('buyer@demo.faltu.local')).toBe(true);
  });

  it('rejects malformed emails', () => {
    expect(isValidEmail('buyer')).toBe(false);
    expect(isValidEmail('buyer@')).toBe(false);
    expect(isValidEmail('@faltu.com')).toBe(false);
  });
});
