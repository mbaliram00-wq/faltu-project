import { describe, expect, it } from 'vitest';
import { inferCartKind } from './cartKind';

describe('inferCartKind', () => {
  it('empty', () => expect(inferCartKind(0, 'north-indian')).toBe('empty'));
  it('food when cuisine set', () => expect(inferCartKind(2, 'north-indian')).toBe('food'));
  it('grocery when no cuisine', () => expect(inferCartKind(3, null)).toBe('grocery'));
});
