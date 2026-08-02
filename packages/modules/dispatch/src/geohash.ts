/** Pure-TS geohash (base32) — no PostGIS/Redis-Geo dependency. */

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

/** Encode lat/lng into a base32 geohash of `precision` chars (1 = 5000km … 9 = 5m). */
export function geohashEncode(lat: number, lng: number, precision: number): string {
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let bits = 0;
  let charIdx = 0;
  let out = '';
  let bit = 0; // 0 = longitude, 1 = latitude (even bit positions)
  while (out.length < precision) {
    if (bit === 0) {
      const mid = (lngMin + lngMax) / 2;
      if (lng >= mid) {
        charIdx = (charIdx << 1) | 1;
        lngMin = mid;
      } else {
        charIdx = charIdx << 1;
        lngMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) {
        charIdx = (charIdx << 1) | 1;
        latMin = mid;
      } else {
        charIdx = charIdx << 1;
        latMax = mid;
      }
    }
    bits += 1;
    bit = (bit + 1) % 2;
    if (bits === 5) {
      out += BASE32[charIdx]!;
      charIdx = 0;
      bits = 0;
    }
  }
  return out;
}

/** Decode geohash → cell center lat/lng. */
export function geohashDecode(cell: string): { lat: number; lng: number } {
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let bit = 0;
  for (const ch of cell) {
    const idx = BASE32.indexOf(ch);
    if (idx < 0) throw new Error(`invalid geohash char: ${ch}`);
    for (let b = 4; b >= 0; b--) {
      const on = (idx >> b) & 1;
      if (bit === 0) {
        const mid = (lngMin + lngMax) / 2;
        if (on) lngMin = mid;
        else lngMax = mid;
      } else {
        const mid = (latMin + latMax) / 2;
        if (on) latMin = mid;
        else latMax = mid;
      }
      bit = (bit + 1) % 2;
    }
  }
  return { lat: (latMin + latMax) / 2, lng: (lngMin + lngMax) / 2 };
}

/** Cell width (lng, degrees) for a precision. */
function cellLngSpan(precision: number): number {
  const lngBits = Math.floor((precision * 5) / 2);
  return 360 / 2 ** lngBits;
}

/** Cell height (lat, degrees) for a precision. */
function cellLatSpan(precision: number): number {
  const latBits = Math.ceil((precision * 5) / 2);
  return 180 / 2 ** latBits;
}

/**
 * Geohash cells covering a radius around a point at a fixed precision.
 * Cell count ≈ (2·latΔ/h+1) × (2·lngΔ/w+1): 25km radius at p4 → ≤9 cells.
 */
export function geohashCells(
  lat: number,
  lng: number,
  radiusKm: number,
  precision: number,
): string[] {
  const latDelta = radiusKm / 111.0;
  const lngDelta = radiusKm / (111.0 * Math.max(0.05, Math.abs(Math.cos((lat * Math.PI) / 180))));
  const h = cellLatSpan(precision);
  const w = cellLngSpan(precision);
  const cells = new Set<string>();
  const lat0 = Math.max(-90, lat - latDelta);
  const lat1 = Math.min(90, lat + latDelta);
  const lng0 = lng - lngDelta;
  const lng1 = lng + lngDelta;
  for (let la = lat0; la <= lat1 + h / 2; la += h) {
    for (let ln = lng0; ln <= lng1 + w / 2; ln += w) {
      cells.add(geohashEncode(la, ln, precision));
    }
  }
  return [...cells];
}
