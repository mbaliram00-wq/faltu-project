/** Resolve one buyer-confirmed checkout destination without a saved-pin fallback. */
export interface CheckoutCoordinate {
  lat: number;
  lng: number;
  label?: string | null;
}
export interface CheckoutSavedPin {
  id?: string;
  lat?: number | string | null;
  lng?: number | string | null;
  label?: string | null;
}
export interface ResolvedCheckoutLocation extends CheckoutCoordinate {
  source: 'saved' | 'current';
  id?: string;
}

function validCoordinates(lat: unknown, lng: unknown): boolean {
  const latitude = Number(lat);
  const longitude = Number(lng);
  return lat != null && lng != null &&
    Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

/**
 * Current location is the canonical coordinate source. A nearby saved pin may
 * supply its stable ID/label, but never replaces the exact selected coordinates.
 * Without an explicit current selection, the caller must ask the buyer to choose.
 */
export function resolveCheckoutLocation(
  savedPins: CheckoutSavedPin[],
  current: CheckoutCoordinate | null | undefined,
): ResolvedCheckoutLocation | null {
  if (!current || !validCoordinates(current.lat, current.lng)) return null;
  const lat = Number(current.lat);
  const lng = Number(current.lng);
  const matchingPin = savedPins.find((pin) =>
    validCoordinates(pin.lat, pin.lng) &&
    Math.abs(Number(pin.lat) - lat) < 1e-4 &&
    Math.abs(Number(pin.lng) - lng) < 1e-4,
  );
  return {
    lat,
    lng,
    label: matchingPin?.label ?? current.label ?? null,
    source: matchingPin ? 'saved' : 'current',
    ...(matchingPin?.id ? { id: matchingPin.id } : {}),
  };
}
