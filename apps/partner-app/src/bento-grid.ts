/**
 * S2.6 — Partner bento dashboard grid. Classic layout: hero 2×2 top-left,
 * everything else 1×1 in reading order. Grid width 4 columns.
 */

export interface BentoCell {
  tile: string;
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
}

export const BENTO_COLS = 4;

export function bentoLayout(tiles: string[], heroTile?: string): BentoCell[] {
  const hero = heroTile ?? tiles[0];
  if (hero && !tiles.includes(hero)) throw new Error(`hero tile not in tiles: ${hero}`);
  const rest = tiles.filter((t) => t !== hero);
  const cells: BentoCell[] = [];
  const occupied = new Set<string>();
  const fill = (x: number, y: number, w: number, h: number): boolean => {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        if (occupied.has(`${xx},${yy}`)) return false;
      }
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) occupied.add(`${xx},${yy}`);
    return true;
  };
  const place = (tile: string, w: number, h: number): BentoCell => {
    for (let y = 0; y < BENTO_COLS; y++)
      for (let x = 0; x <= BENTO_COLS - w; x++) if (fill(x, y, w, h)) return { tile, col: x, row: y, colSpan: w, rowSpan: h };
    throw new Error(`no room for tile ${tile}`);
  };
  if (hero) cells.push(place(hero, 2, 2));
  for (const tile of rest) cells.push(place(tile, 1, 1));
  return cells;
}
