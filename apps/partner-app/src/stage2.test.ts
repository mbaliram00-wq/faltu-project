import { describe, it, expect } from 'vitest';
import { bentoLayout } from './bento-grid.js';

describe('S2.6 — partner bento dashboard grid', () => {
  it('places a hero tile spanning 2×2', () => {
    const cells = bentoLayout(['revenue', 'orders', 'items'], 'revenue');
    expect(cells.find((c) => c.tile === 'revenue')?.colSpan).toBe(2);
    expect(cells.find((c) => c.tile === 'revenue')?.rowSpan).toBe(2);
  });

  it('fills remaining cells 1×1', () => {
    const cells = bentoLayout(['revenue', 'orders', 'items']);
    expect(cells.find((c) => c.tile === 'orders')).toMatchObject({ colSpan: 1, rowSpan: 1 });
  });

  it('never exceeds the grid width', () => {
    const cells = bentoLayout(['a', 'b', 'c', 'd', 'e']);
    for (const c of cells) expect(c.col + c.colSpan).toBeLessThanOrEqual(4);
  });

  it('lays every tile exactly once', () => {
    const tiles = ['revenue', 'orders', 'items', 'returns', 'stock'];
    const cells = bentoLayout(tiles);
    expect(cells.map((c) => c.tile).sort()).toEqual([...tiles].sort());
  });

  it('never overlaps the hero span when the hero is not first', () => {
    const cells = bentoLayout(['orders', 'revenue', 'items', 'returns', 'stock'], 'revenue');
    const hero = cells.find((c) => c.tile === 'revenue')!;
    const others = cells.filter((c) => c.tile !== 'revenue');
    for (const o of others) {
      const overlap =
        o.col < hero.col + hero.colSpan &&
        o.col + o.colSpan > hero.col &&
        o.row < hero.row + hero.rowSpan &&
        o.row + o.rowSpan > hero.row;
      expect(overlap).toBe(false);
    }
  });

  it('rejects unknown hero tile', () => {
    expect(() => bentoLayout(['revenue'], 'nope')).toThrow(/hero/);
  });
});
