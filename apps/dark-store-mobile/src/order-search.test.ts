import { describe, expect, it } from 'vitest';
import { matchesOrderSearch } from './order-search.js';

describe('mobile order search', () => {
  const fields = [
    'order-123',
    'buyer-456',
    'atta 5 kg',
    'Aashirvaad',
    '8901234567890',
    'Grocery',
  ];

  it('matches order, buyer and catalog metadata without case sensitivity', () => {
    expect(matchesOrderSearch('ORDER-123', fields)).toBe(true);
    expect(matchesOrderSearch('buyer-456', fields)).toBe(true);
    expect(matchesOrderSearch('aashirvaad', fields)).toBe(true);
    expect(matchesOrderSearch('8901234567890', fields)).toBe(true);
    expect(matchesOrderSearch('atta 5 kg', fields)).toBe(true);
  });

  it('treats whitespace-only input as no filter', () => {
    expect(matchesOrderSearch('   ', fields)).toBe(true);
  });

  it('returns false when no loaded field matches', () => {
    expect(matchesOrderSearch('toothpaste', fields)).toBe(false);
  });
});
