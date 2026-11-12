import { describe, expect, it } from 'vitest';
import { NO_PIN_MESSAGE, checkoutBlocked, serviceabilityLabel } from './checkoutGate';

const ready = {
  placing: false,
  lineCount: 1,
  needMorePaisa: 0,
  serviceable: true,
  pinsLoaded: true,
  hasPin: true,
};

describe('checkoutBlocked', () => {
  it('allows a ready checkout', () => {
    expect(checkoutBlocked(ready)).toBe(false);
  });

  it('blocks while an order is already in flight', () => {
    expect(checkoutBlocked({ ...ready, placing: true })).toBe(true);
  });

  it('blocks an empty cart and a cart under the store minimum', () => {
    expect(checkoutBlocked({ ...ready, lineCount: 0 })).toBe(true);
    expect(checkoutBlocked({ ...ready, needMorePaisa: 1 })).toBe(true);
  });

  it('blocks an out-of-range pin and an unfinished range check', () => {
    expect(checkoutBlocked({ ...ready, serviceable: false })).toBe(true);
    expect(checkoutBlocked({ ...ready, serviceable: true })).toBe(false);
    expect(checkoutBlocked({ ...ready, serviceable: null })).toBe(true);
  });

  it('blocks until the address book has loaded', () => {
    expect(checkoutBlocked({ ...ready, pinsLoaded: false })).toBe(true);
  });

  it('blocks with no delivery pin — orders must not ship to nowhere', () => {
    expect(checkoutBlocked({ ...ready, hasPin: false })).toBe(true);
  });

  it('stays blocked when several reasons overlap', () => {
    expect(
      checkoutBlocked({
        placing: false,
        lineCount: 2,
        needMorePaisa: 500,
        serviceable: false,
        pinsLoaded: false,
        hasPin: false,
      }),
    ).toBe(true);
  });

  it('carries a user-facing message for the missing pin', () => {
    expect(NO_PIN_MESSAGE).toBe('Choose a delivery location to place your order');
  });
});

describe('serviceabilityLabel', () => {
  it('is silent when serviceable', () => {
    expect(serviceabilityLabel(true, { distanceKm: 0.3, radiusKm: 3, openNow: true })).toBeNull();
  });

  it('says Store closed when in range but shut', () => {
    expect(serviceabilityLabel(false, { distanceKm: 0.3, radiusKm: 3, openNow: false })).toBe('Store closed');
  });

  it('says Out of range when outside the radius', () => {
    expect(serviceabilityLabel(false, { distanceKm: 12, radiusKm: 3, openNow: true })).toBe('Out of range');
    expect(serviceabilityLabel(false, null)).toBe('Out of range');
  });
});
