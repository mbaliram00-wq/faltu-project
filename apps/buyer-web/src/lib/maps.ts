/**
 * Live rider map without a map SDK: OpenStreetMap's public embed.
 * ponytail: one URL, no tiles key — swap to MapLibre when we need marker
 * clustering or branding (shortcut: single marker + bbox only).
 */
export function osmRiderMapUrl(lat: number, lng: number, spanDeg = 0.01): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return '';
  const bbox = [lng - spanDeg, lat - spanDeg, lng + spanDeg, lat + spanDeg]
    .map((n) => n.toFixed(5))
    .join(',');
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(5)},${lng.toFixed(5)}`;
}
