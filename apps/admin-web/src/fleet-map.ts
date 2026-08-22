/**
 * Fleet map projection (REALTIME_OPS_DASHBOARD.md Fleet map row): live
 * rider fixes → SVG coords inside an anchor-city bounding box. Pure math —
 * no tile server / external map lib.
 */

export interface FleetPoint {
  riderId: string;
  lat: number;
  lng: number;
  speedKmh?: number;
  batteryLevel?: number;
  /** Last frame time (Date.now() ms) — stale riders drop off the panel. */
  updatedAt: number;
}

/** Demo anchor city box (~±6km around Gurgaon Sector 29). */
export const FLEET_VIEW = {
  lat: 28.4595,
  lng: 77.0266,
  spanDeg: 0.12,
};

/** Riders dark for longer than this leave the map until their next ping. */
export const STALE_MS = 60_000;

/** Percent coords (0–100, y north-up) clamped to the viewport; null on junk input. */
export function projectRider(
  lat: number,
  lng: number,
  view = FLEET_VIEW,
): { x: number; y: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const fx = ((lng - view.lng) / view.spanDeg + 0.5) * 100;
  const fy = (0.5 - (lat - view.lat) / view.spanDeg) * 100;
  return {
    x: Math.min(100, Math.max(0, fx)),
    y: Math.min(100, Math.max(0, fy)),
  };
}

/** Riders dark for >1 minute leave the map until their next ping. */
export function pruneStale(
  points: FleetPoint[],
  nowMs: number,
  staleAfterMs: number = STALE_MS,
): FleetPoint[] {
  return points.filter((p) => nowMs - p.updatedAt <= staleAfterMs);
}
