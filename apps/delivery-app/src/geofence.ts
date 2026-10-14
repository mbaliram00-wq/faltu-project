/**
 * Arrival detection (geofence). World-class rider apps auto-arrive instead of
 * asking the rider to tap "I'm here" — but only where a coordinate is known.
 * Drop-off coords are not collected yet, so customer arrival stays manual.
 */

/** Radius that counts as "at the pickup" (GPS noise vs store footprint). */
export const ARRIVAL_RADIUS_M = 150;

export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in meters (haversine; pure, no deps). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * True when the rider is inside the arrival fence. Null/missing inputs are
 * never "arrived" — a stale or absent fix must not fire a transition.
 */
export function isWithinArrivalRadius(
  position: LatLng | null | undefined,
  target: LatLng | null | undefined,
  radiusM: number = ARRIVAL_RADIUS_M,
): boolean {
  if (!position || !target) return false;
  if (!Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return false;
  if (!Number.isFinite(target.lat) || !Number.isFinite(target.lng)) return false;
  return haversineMeters(position, target) <= radiusM;
}
