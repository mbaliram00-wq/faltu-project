// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { statusLabel } from './labels';

describe('statusLabel', () => {
  it('maps known statuses', () => {
    expect(statusLabel('CREATED')).toBe('Order placed');
    expect(statusLabel('IN_TRANSIT')).toBe('On the way');
    expect(statusLabel('DELIVERED')).toBe('Delivered');
  });
  it('passes through unknown statuses', () => {
    expect(statusLabel('FOOBAR')).toBe('FOOBAR');
  });
});
