import { describe, expect, it } from 'vitest';
import { geohashDecode, geohashEncode, geohashNeighbors, haversineKm } from './geo.js';

describe('geohashNeighbors', () => {
  it('returns the 8 distinct surrounding cells', () => {
    const cell = geohashEncode(28.461, 77.031, 7);
    const neighbors = geohashNeighbors(cell);
    expect(new Set(neighbors).size).toBe(8);
    expect(neighbors).not.toContain(cell);
  });

  it('includes the cell of a nearby point inside the same neighbourhood', () => {
    const cell = geohashEncode(28.461, 77.031, 7);
    const nearbyCell = geohashEncode(28.46, 77.03, 7);
    expect(haversineKm({ lat: 28.46, lng: 77.03 }, geohashDecode(cell))).toBeLessThan(1);
    expect(geohashNeighbors(cell)).toContain(nearbyCell);
  });
});
