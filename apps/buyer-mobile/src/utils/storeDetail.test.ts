import { describe, expect, it } from 'vitest';
import type { Store } from '@faltu/api-client';
import { offerChipLabel, storeClosed, storeStatus } from './storeDetail';

const ANCHORED: Store = {
  id: 's1',
  name: 'Faltu Demo Store',
  openNow: true,
  openLocal: '07:00',
  closeLocal: '23:30',
  etaMinutes: 10,
  deliveryFeePaisa: 2900,
  freeDeliveryAbovePaisa: 19900,
  timezone: 'Asia/Kolkata',
};

const NO_ANCHOR: Store = { id: 's2', name: 'Store without city' };

describe('storeStatus', () => {
  it('reads fulfillment off the store payload', () => {
    const s = storeStatus(ANCHORED);
    expect(s.isOpen).toBe(true);
    expect(s.etaMinutes).toBe(10);
    expect(s.deliveryFeePaisa).toBe(2900);
    expect(s.freeAbovePaisa).toBe(19900);
    expect(s.hoursLabel).toBe('07:00 – 23:30');
  });

  it('cityless store → all unknown, never a zero fee or fake ETA', () => {
    const s = storeStatus(NO_ANCHOR);
    expect(s.isOpen).toBeNull();
    expect(s.etaMinutes).toBeNull();
    expect(s.deliveryFeePaisa).toBeNull();
    expect(s.freeAbovePaisa).toBeNull();
    expect(s.hoursLabel).toBeNull();
  });

  it('null/false payloads degrade to unknown, not to zero', () => {
    const s = storeStatus({ id: 's3', name: 'x', openNow: null, etaMinutes: null, deliveryFeePaisa: null });
    expect(s.isOpen).toBeNull();
    expect(s.etaMinutes).toBeNull();
    expect(s.deliveryFeePaisa).toBeNull();
  });

  it('handles null/undefined store', () => {
    expect(storeStatus(null).isOpen).toBeNull();
    expect(storeStatus(undefined).etaMinutes).toBeNull();
  });
});

describe('storeClosed', () => {
  it('only positively-known closed blocks ADD', () => {
    expect(storeClosed({ id: 's', name: 'x', openNow: false })).toBe(true);
    expect(storeClosed(ANCHORED)).toBe(false);
    expect(storeClosed(NO_ANCHOR)).toBe(false);
    expect(storeClosed(null)).toBe(false);
  });
});

describe('offerChipLabel', () => {
  it('joins code and description', () => {
    expect(offerChipLabel({ code: 'SAVE50', description: '₹50 off when cart ≥ ₹100' })).toBe(
      'SAVE50 · ₹50 off when cart ≥ ₹100',
    );
  });

  it('falls back to the bare code', () => {
    expect(offerChipLabel({ code: 'FREEDEL', description: '' })).toBe('FREEDEL');
  });
});
