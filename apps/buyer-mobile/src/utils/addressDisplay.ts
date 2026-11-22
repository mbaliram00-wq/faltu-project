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
  const parts = [
    line1,
    details.locality,
    details.landmark ? `Near ${details.landmark}` : '',
    details.block,
    details.district,
  ].map((part) => part?.trim() ?? '').filter(Boolean);
  const main = title && parts.length ? `${title} — ${parts.join(', ')}` : title || parts.join(', ');
  const pincode = details.pincode?.trim() ?? '';
  // Preserve a supplied 6-digit PIN at the end even if a long locality/landmark
  // string needs truncation; it is the most useful structured hint for sorting.
  const suffix = pincode ? `, ${pincode}` : '';
  const mainBudget = Math.max(0, MAX_PIN_LABEL_LEN - suffix.length);
  return `${main.slice(0, mainBudget)}${suffix}`.slice(0, MAX_PIN_LABEL_LEN);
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
  const [savedTitle = '', ...savedDetails] = (pin.label?.trim() ?? '').split(' — ');
  const detail = [
    savedDetails.join(' — ').trim(),
    pin.citySlug?.trim() ?? '',
  ].filter(Boolean);
  return {
    // composePinLabel stores the display title and full street/locality detail
    // in one field; split it back so Home remains a stable semantic selector.
    title: savedTitle.trim() || fallback,
    detail: detail.join(' · '),
  };
}
