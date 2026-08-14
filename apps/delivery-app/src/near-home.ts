/**
 * S2.15 — Last-order-near-home: suggest heading home when the final drop-off
 * lands close to the rider's home cell. Haversine is overkill at cell scale —
 * cells are ~100 m; treat them as a flat grid (ponytail: fine ≤ 2 km).
 */

export interface Cell {
  x: number;
  y: number;
}

export interface NearHomeBanner {
  suggested: boolean;
  distanceKm: number;
}

export function nearHomeBanner(
  lastOrderEndCell: Cell,
  homeCell: Cell,
  thresholdKm: number,
): NearHomeBanner | null {
  const dx = (lastOrderEndCell.x - homeCell.x) * 0.1;
  const dy = (lastOrderEndCell.y - homeCell.y) * 0.1;
  const distanceKm = Math.sqrt(dx * dx + dy * dy);
  if (distanceKm <= thresholdKm) return { suggested: true, distanceKm: Number(distanceKm.toFixed(2)) };
  return null;
}
