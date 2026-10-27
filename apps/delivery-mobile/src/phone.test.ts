import { describe, expect, it } from 'vitest';
import { toPhoneE164 } from './phone';

describe('toPhoneE164', () => {
  it('defaults bare 10-digit numbers to +91', () => {
    expect(toPhoneE164('6666666666')).toBe('+916666666666');
    expect(toPhoneE164('666 66 66666')).toBe('+916666666666');
  });

  it('passes E.164 through and rejects junk', () => {
    expect(toPhoneE164('+916666666666')).toBe('+916666666666');
    expect(toPhoneE164('12345')).toBeNull();
    expect(toPhoneE164('')).toBeNull();
  });
});
