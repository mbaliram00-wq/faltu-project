/**
 * S2.17 — Fleet ops console layers: rider markers + surge heat cells on a
 * grid overlay. Pure map data; the consumer renders the layer.
 */

export interface RiderPos {
  riderId: string;
  cell: { x: number; y: number };
  status: 'idle' | 'moving';
}

export interface RiderMarker {
  riderId: string;
  x: number;
  y: number;
  busy: boolean;
}

export interface SurgeCell {
  zoneId: string;
  level: number;
}

export interface FleetLayer {
  markers: RiderMarker[];
  surgeCells: SurgeCell[];
}

export function fleetLayer(
  riders: RiderPos[],
  surgeCells: SurgeCell[],
  grid: { cols: number; rows: number } = { cols: 10, rows: 10 },
): FleetLayer {
  const markers = riders.map((r) => {
    if (r.cell.x < 0 || r.cell.x >= grid.cols || r.cell.y < 0 || r.cell.y >= grid.rows) {
      throw new Error(`rider ${r.riderId} outside grid`);
    }
    return { riderId: r.riderId, x: r.cell.x, y: r.cell.y, busy: r.status === 'moving' };
  });
  const clamped = surgeCells.map((z) => ({
    zoneId: z.zoneId,
    level: Math.min(3, Math.max(0, Math.round(z.level))),
  }));
  return { markers, surgeCells: clamped };
}
