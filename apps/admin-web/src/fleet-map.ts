/**
 * Live fleet point projection for the admin operations panel.
 *
 * The admin sees a global fleet. A fixed demo-city anchor (previously Gurgaon)
 * silently hid or clamped riders in other Faltu service areas. Fit the current
 * fresh point set instead. This is a relative scatter plot, not a street map.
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

export interface FleetView {
  centerLat: number;
  centerLng: number;
  spanLat: number;
  spanLng: number;
}

/** Riders dark for longer than this leave the map until their next ping. */
export const STALE_MS = 60_000;
const MIN_SPAN_DEG = 0.008;
const VIEW_PADDING = 1.25;

function validCoordinate(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Fits all valid rider fixes with breathing room. Minimum spans prevent one
 * rider or a group with identical coordinates from producing division by zero.
 */
export function fitFleetView(points: FleetPoint[]): FleetView | null {
  const valid = points.filter((point) => validCoordinate(point.lat, point.lng));
  if (valid.length === 0) return null;

  const latitudes = valid.map((point) => point.lat);
  const longitudes = valid.map((point) => point.lng);
  const minLat = Math.min(...latitudes);
  const maxLat = Math.max(...latitudes);
  const minLng = Math.min(...longitudes);
  const maxLng = Math.max(...longitudes);

  return {
    centerLat: (minLat + maxLat) / 2,
    centerLng: (minLng + maxLng) / 2,
    spanLat: Math.max(maxLat - minLat, MIN_SPAN_DEG) * VIEW_PADDING,
    spanLng: Math.max(maxLng - minLng, MIN_SPAN_DEG) * VIEW_PADDING,
  };
}

/** Percent coords (0–100, y north-up); null on junk input or missing view. */
export function projectRider(
  lat: number,
  lng: number,
  view: FleetView | null,
): { x: number; y: number } | null {
  if (!view || !validCoordinate(lat, lng) || !Number.isFinite(view.spanLat) ||
      !Number.isFinite(view.spanLng) || view.spanLat <= 0 || view.spanLng <= 0) return null;
  const x = ((lng - (view.centerLng - view.spanLng / 2)) / view.spanLng) * 100;
  const y = (1 - (lat - (view.centerLat - view.spanLat / 2)) / view.spanLat) * 100;
  return {
    x: Math.min(100, Math.max(0, x)),
    y: Math.min(100, Math.max(0, y)),
  };
}

/** Riders dark for >1 minute leave the panel until their next ping. */
export function pruneStale(
  points: FleetPoint[],
  nowMs: number,
  staleAfterMs: number = STALE_MS,
): FleetPoint[] {
  return points.filter((point) => {
    const ageMs = nowMs - point.updatedAt;
    return validCoordinate(point.lat, point.lng) && Number.isFinite(point.updatedAt) &&
      ageMs >= 0 && ageMs <= staleAfterMs;
  });
}
