import { describe, expect, it } from 'vitest';
import { matchesOrderSearch } from './order-search';

describe('matchesOrderSearch', () => {
  it('matches order ids and buyer ids case-insensitively', () => {
    expect(matchesOrderSearch('ord-123', ['ORD-123', 'buyer-9'])).toBe(true);
    expect(matchesOrderSearch('BUYER-9', ['ORD-123', 'buyer-9'])).toBe(true);
  });

  it('matches hydrated product names, barcodes and brands supplied by the caller', () => {
    const fields = ['ORD-123', 'Amul Toned Milk 500 ml', '8901234567890', 'Amul'];
    expect(matchesOrderSearch('toned milk', fields)).toBe(true);
    expect(matchesOrderSearch('8901234567890', fields)).toBe(true);
    expect(matchesOrderSearch('amul', fields)).toBe(true);
  });

  it('ignores empty query and whitespace-only fields safely', () => {
    expect(matchesOrderSearch('   ', ['ORD-1'])).toBe(true);
    expect(matchesOrderSearch('missing', [null, undefined, ''])).toBe(false);
  });
});
