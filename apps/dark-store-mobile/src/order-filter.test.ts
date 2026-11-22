import { describe, expect, it } from 'vitest';
import { matchesOrderFilter } from './order-filter';

describe('mobile order status and text filters', () => {
  const fields = ['order-123', 'buyer-456', 'Amul milk 1L', 'AMUL'];

  it('applies text search inside the delayed bucket', () => {
    expect(matchesOrderFilter('DELAYED', 'PAYMENT_CONFIRMED', { delayed: true, exception: false }, 'milk', fields)).toBe(true);
    expect(matchesOrderFilter('DELAYED', 'PAYMENT_CONFIRMED', { delayed: true, exception: false }, 'atta', fields)).toBe(false);
    expect(matchesOrderFilter('DELAYED', 'PAYMENT_CONFIRMED', { delayed: false, exception: false }, 'milk', fields)).toBe(false);
  });

  it('applies text search inside the exception bucket', () => {
    expect(matchesOrderFilter('EXCEPTIONS', 'PICKING', { delayed: false, exception: true }, 'buyer-456', fields)).toBe(true);
    expect(matchesOrderFilter('EXCEPTIONS', 'PICKING', { delayed: false, exception: true }, 'rice', fields)).toBe(false);
    expect(matchesOrderFilter('EXCEPTIONS', 'PICKING', { delayed: false, exception: false }, '', fields)).toBe(false);
  });

  it('keeps delivery bucket and ordinary status filters searchable', () => {
    expect(matchesOrderFilter('IN_DELIVERY', 'IN_TRANSIT', { delayed: false, exception: false }, 'Amul', fields)).toBe(true);
    expect(matchesOrderFilter('IN_DELIVERY', 'PACKED', { delayed: false, exception: false }, 'Amul', fields)).toBe(false);
    expect(matchesOrderFilter('STORE_ACCEPTED', 'STORE_ACCEPTED', { delayed: false, exception: false }, '123', fields)).toBe(true);
    expect(matchesOrderFilter('', 'STORE_ACCEPTED', { delayed: false, exception: false }, 'not-present', fields)).toBe(false);
  });
});
