/** In-memory presentation guard for a server-issued pickup handover code. */
export interface PickupHandoverDisplayCode {
  code: string;
  expiresAt: string;
}

/**
 * The server remains authoritative when the rider redeems the code. This
 * helper only prevents the store UI from continuing to display a code after
 * the server-provided expiry timestamp according to the device clock.
 */
export function isPickupHandoverDisplayCodeActive(
  value: PickupHandoverDisplayCode | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!value || !value.code.trim()) return false;
  const expiresAt = Date.parse(value.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt > nowMs;
}
