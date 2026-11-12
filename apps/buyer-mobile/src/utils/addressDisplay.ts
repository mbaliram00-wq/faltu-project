/** Saved pin has one string field. Coords are not an address. */

export const MAX_PIN_LABEL_LEN = 240;

export interface PinAddressDetails {
  locality?: string;
  landmark?: string;
  block?: string;
  district?: string;
  pincode?: string;
}

/**
 * Keep Bihar-friendly address details in the existing pin label contract
 * until the backend supports first-class structured address fields.
 */
export function composePinLabel(
  label: string,
  line1: string,
  details: PinAddressDetails = {},
): string {
  const title = label.trim();
  const address = [
    line1,
    details.locality,
    details.landmark ? `Near ${details.landmark}` : '',
    details.block,
    details.district,
    details.pincode,
  ].map((part) => part?.trim() ?? '').filter(Boolean).join(', ');
  const raw = title && address ? `${title} — ${address}` : title || address;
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
