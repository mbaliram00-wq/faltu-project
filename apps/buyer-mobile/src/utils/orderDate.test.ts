import { describe, expect, it, vi } from 'vitest';
import { formatOrderTimestamp } from './orderDate';

describe('formatOrderTimestamp', () => {
  it('uses the app-selected locale instead of the device locale', () => {
    const spy = vi.spyOn(Date.prototype, 'toLocaleString').mockReturnValue('formatted');
    try {
      expect(formatOrderTimestamp('2027-01-01T10:30:00Z', 'en')).toBe('formatted');
      expect(spy).toHaveBeenLastCalledWith('en-IN', expect.objectContaining({ day: 'numeric', month: 'short' }));
      expect(formatOrderTimestamp('2027-01-01T10:30:00Z', 'hi')).toBe('formatted');
      expect(spy).toHaveBeenLastCalledWith('hi-IN', expect.objectContaining({ day: 'numeric', month: 'short' }));
      expect(formatOrderTimestamp('2027-01-01T10:30:00Z', 'bho')).toBe('formatted');
      expect(spy).toHaveBeenLastCalledWith('hi-IN', expect.objectContaining({ day: 'numeric', month: 'short' }));
    } finally {
      spy.mockRestore();
    }
  });

  it('returns an empty string for missing or invalid timestamps', () => {
    expect(formatOrderTimestamp(null, 'en')).toBe('');
    expect(formatOrderTimestamp(undefined, 'en')).toBe('');
    expect(formatOrderTimestamp('not-a-date', 'en')).toBe('');
  });
});
