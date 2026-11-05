import { describe, expect, it } from 'vitest';
import { shortTarget } from './ids.js';

describe('shortTarget', () => {
  it('keeps short identifiers unchanged', () => {
    expect(shortTarget('abc123')).toBe('abc123');
  });

  it('truncates long identifiers to eight characters plus an ellipsis', () => {
    expect(shortTarget('9872248e-c0ba')).toBe('9872248e…');
  });

  it('preserves the ellipsis only for values longer than eight characters', () => {
    expect(shortTarget('12345678')).toBe('12345678');
    expect(shortTarget('123456789')).toBe('12345678…');
  });
});
