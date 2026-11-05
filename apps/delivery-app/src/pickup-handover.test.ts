import { describe, expect, it } from 'vitest';
import { normalizePickupHandoverCode } from './pickup-handover.js';

describe('normalizePickupHandoverCode', () => {
  it('normalizes case and removes spaces or punctuation', () => {
    expect(normalizePickupHandoverCode(' ab-12 cd ')).toBe('AB12CD');
  });

  it('truncates to six characters and handles blank input', () => {
    expect(normalizePickupHandoverCode('abcdef99')).toBe('ABCDEF');
    expect(normalizePickupHandoverCode('  - ')).toBe('');
  });
});
