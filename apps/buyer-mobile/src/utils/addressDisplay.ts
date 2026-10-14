/** Saved pin has one string field. Coords are not an address. */

export const MAX_PIN_LABEL_LEN = 80;

export function composePinLabel(label: string, line1: string): string {
  const l = label.trim();
  const line = line1.trim();
  const raw = l && line && l !== line ? `${l} — ${line}` : l || line;
  return raw.slice(0, MAX_PIN_LABEL_LEN);
}

export function formatGeocode(
  row: {
    street?: string | null;
    name?: string | null;
    district?: string | null;
    city?: string | null;
    region?: string | null;
  } | null,
): string | null {
  if (!row) return null;
  const parts = [row.street || row.name, row.district, row.city, row.region]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  const uniq = [...new Set(parts)];
  return uniq.length ? uniq.join(', ') : null;
}

export function pinLines(
  pin: { label?: string | null; citySlug?: string | null },
  fallback = 'Saved pin',
): { title: string; detail: string } {
  return {
    title: pin.label?.trim() || fallback,
    detail: pin.citySlug?.trim() ?? '',
  };
}
