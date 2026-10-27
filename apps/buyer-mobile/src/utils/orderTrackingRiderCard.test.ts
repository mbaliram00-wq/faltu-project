import { describe, it, expect } from 'vitest';
import { riderCardMode, TERMINAL_ORDER_STATUSES } from './orderTrackingRiderCard';

describe('riderCardMode', () => {
  it('hides everything while the timeline has not loaded', () => {
    expect(riderCardMode('DELIVERED', false, true, false)).toBeNull();
    expect(riderCardMode('ASSIGNED', false, true, true)).toBeNull();
  });

  it('hides everything for terminal statuses, even with a live rider position', () => {
    for (const s of ['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'FAILED_DELIVERY']) {
      expect(riderCardMode(s, true, true, true)).toBeNull();
      expect(riderCardMode(s, true, true, false)).toBeNull();
    }
  });

  it('shows the map when a rider position is available', () => {
    expect(riderCardMode('ASSIGNED', true, true, true)).toBe('map');
    expect(riderCardMode('IN_TRANSIT', true, true, true)).toBe('map');
  });

  it('shows the locating card when a rider is assigned but not yet tracked', () => {
    expect(riderCardMode('ASSIGNED', true, true, false)).toBe('locating');
    expect(riderCardMode('PACKED', true, true, false)).toBe('locating');
  });

  it('shows nothing when no rider is assigned', () => {
    expect(riderCardMode('PACKED', true, false, false)).toBeNull();
    expect(riderCardMode('STORE_ACCEPTED', true, false, false)).toBeNull();
  });

  it('the terminal set matches the screen constant', () => {
    expect(TERMINAL_ORDER_STATUSES.has('DELIVERED')).toBe(true);
    expect(TERMINAL_ORDER_STATUSES.has('ASSIGNED')).toBe(false);
  });
});
