import { describe, it, expect } from 'vitest';
import { shiftBlockMove } from './schedule-shift.js';

describe('S2.19 — team scheduling drag-drop', () => {
  const blocks = [
    { id: 'a', riderId: 'r1', startLocal: '2026-08-17T09:00', endLocal: '2026-08-17T13:00' },
    { id: 'b', riderId: 'r1', startLocal: '2026-08-17T14:00', endLocal: '2026-08-17T18:00' },
    { id: 'c', riderId: 'r2', startLocal: '2026-08-17T09:00', endLocal: '2026-08-17T17:00' },
  ];

  it('reorders blocks on drop', () => {
    const out = shiftBlockMove(blocks, 'c', 0);
    expect(out.blocks.map((b) => b.id)).toEqual(['c', 'a', 'b']);
    expect(out.moved).toBe(true);
  });

  it('no-ops a drop onto its own position', () => {
    const out = shiftBlockMove(blocks, 'a', 0);
    expect(out.moved).toBe(false);
  });

  it('rejects a drop that creates a same-rider overlap', () => {
    const bad = [
      { id: 'a', riderId: 'r1', startLocal: '2026-08-17T09:00', endLocal: '2026-08-17T13:00' },
      { id: 'b', riderId: 'r1', startLocal: '2026-08-17T12:00', endLocal: '2026-08-17T15:00' },
    ];
    expect(() => shiftBlockMove(bad, 'b', 0)).toThrow(/overlap/);
  });
});
