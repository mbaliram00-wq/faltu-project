/**
 * Pickup handover codes are six alphanumeric characters. Normalize at the
 * input boundary so riders can paste mixed-case text without sending spaces
 * or punctuation to the server.
 */
export function normalizePickupHandoverCode(value: string): string {
  return value.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
}
