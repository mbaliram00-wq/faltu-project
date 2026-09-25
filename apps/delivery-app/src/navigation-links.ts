/**
 * Navigation + safety handoffs. No map SDK in the app (bundle budget): the
 * rider taps once and the platform maps app opens with the destination —
 * `geo:` on Android, Apple Maps on iOS, Google Maps on web.
 */

export interface MapTarget {
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}

/** Emergency number by region; India-first (112 is the unified helpline). */
export const EMERGENCY_NUMBER = '112';

function hasCoords(t: MapTarget): t is MapTarget & { lat: number; lng: number } {
  return typeof t.lat === 'number' && Number.isFinite(t.lat) && typeof t.lng === 'number' && Number.isFinite(t.lng);
}

/**
 * Platform-specific maps URL. Coordinates win; a bare address is geocoded by
 * the maps app (`q=`), which is the honest fallback until drop-off coords are
 * collected at checkout.
 */
export function mapsUrl(target: MapTarget, platform: string): string | null {
  const label = target.address?.trim() || null;
  const query = label ? encodeURIComponent(label) : null;
  if (hasCoords(target)) {
    const coords = `${target.lat},${target.lng}`;
    if (platform === 'ios') return `maps://?daddr=${coords}${label ? `&q=${query}` : ''}`;
    if (platform === 'android') return `geo:${coords}?q=${coords}${label ? `(${query})` : ''}`;
    return `https://www.google.com/maps/dir/?api=1&destination=${coords}`;
  }
  if (!query) return null;
  if (platform === 'ios') return `maps://?q=${query}`;
  if (platform === 'android') return `geo:0,0?q=${query}`;
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/** Dial URL for the platform emergency service. */
export function sosUrl(number: string = EMERGENCY_NUMBER): string {
  return `tel:${number}`;
}

export interface ShareTripInput {
  orderId: string;
  status: string;
  destination?: string | null;
  riderName?: string | null;
}

/**
 * One-line trip summary for the OS share sheet (WhatsApp to family is the
 * real-world "share trip" in India).
 */
export function shareTripText(input: ShareTripInput): string {
  const parts = [
    `I'm delivering order ${input.orderId.slice(0, 8)}`,
    input.destination ? `to ${input.destination}` : null,
    `(${input.status.replace(/_/g, ' ').toLowerCase()})`,
    input.riderName ? `— ${input.riderName}` : null,
  ].filter(Boolean);
  return parts.join(' ');
}
