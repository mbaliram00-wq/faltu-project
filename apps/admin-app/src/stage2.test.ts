import { describe, it, expect } from 'vitest';
import { fleetLayer } from './fleet-map.js';

describe('S2.17 — fleet ops console layers', () => {
  it('places one marker per rider', () => {
    const layer = fleetLayer(
      [
        { riderId: 'r1', cell: { x: 1, y: 1 }, status: 'idle' },
        { riderId: 'r2', cell: { x: 3, y: 2 }, status: 'moving' },
      ],
      [{ zoneId: 'z1', level: 2 }],
    );
    expect(layer.markers.length).toBe(2);
    expect(layer.markers.find((m) => m.riderId === 'r2')?.busy).toBe(true);
  });

  it('passes through surge cells', () => {
    const layer = fleetLayer([], [{ zoneId: 'z1', level: 2 }]);
    expect(layer.surgeCells).toEqual([{ zoneId: 'z1', level: 2 }]);
  });

  it('rejects riders outside the grid', () => {
    expect(() =>
      fleetLayer(
        [{ riderId: 'r1', cell: { x: 50, y: 50 }, status: 'idle' }],
        [],
        { cols: 10, rows: 10 },
      ),
    ).toThrow(/grid/);
  });
});
