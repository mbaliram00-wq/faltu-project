import { describe, it, expect } from 'vitest';
import { storePicker } from './store-picker.js';

type StoreCandidate = { id: string; name: string; isOpen: boolean; distanceKm: number; etaMin: number | null };

describe('store picker', () => {
  const nearby: StoreCandidate = { id: 's1', name: 'Sector 14', isOpen: true, distanceKm: 1.2, etaMin: 8 };
  const far: StoreCandidate = { id: 's2', name: 'Sector 22', isOpen: true, distanceKm: 6, etaMin: 15 };
  const closed: StoreCandidate = { id: 's3', name: 'Sector 7', isOpen: false, distanceKm: 0.5, etaMin: 5 };
  const slow: StoreCandidate = { id: 's4', name: 'DLF Phase 3', isOpen: true, distanceKm: 2, etaMin: 25 };

  it('picks the store with the lowest ETA as default', () => {
    const r = storePicker([nearby, far]);
    expect(r.storeId).toBe('s1');
    expect(r.stores.length).toBe(1);
  });

  it('drops closed stores even when distance/ETA is perfect', () => {
    const r = storePicker([closed, nearby]);
    expect(r.stores.every((s) => s.id !== 's3')).toBe(true);
    expect(r.storeId).toBe('s1');
  });

  it('drops stores beyond the distance limit', () => {
    const r = storePicker([far, nearby]);
    expect(r.stores.length).toBe(1);
    expect(r.storeId).toBe('s1');
  });

  it('drops stores beyond the ETA limit', () => {
    const r = storePicker([slow, nearby]);
    expect(r.stores.length).toBe(1);
    expect(r.storeId).toBe('s1');
  });

  it('returns null when no stores are eligible', () => {
    const r = storePicker([closed, far]);
    expect(r.storeId).toBeNull();
    expect(r.statusText).toMatch(/no open/i);
  });

  it('custom limits override the defaults', () => {
    const r = storePicker([far], { maxDistanceKm: 10, maxEtaMin: 30 });
    expect(r.storeId).toBe('s2');
  });

  it('statusText carries a live-region string', () => {
    const r = storePicker([nearby]);
    expect(typeof r.statusText).toBe('string');
    expect(r.statusText.length).toBeGreaterThan(0);
  });
});
