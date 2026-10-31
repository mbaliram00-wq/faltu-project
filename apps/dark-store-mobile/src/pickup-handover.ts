export interface PickupHandoverFlagSnapshot {
  enabled: boolean;
  killSwitch: boolean;
  rolloutPercentage?: number;
  userIds?: unknown[];
  cohorts?: unknown[];
  devices?: unknown[];
  geoAreas?: unknown[];
  afterDate?: string | null;
}

/**
 * Mirrors the backend flag evaluation for the no-context store app caller.
 * This intentionally hides the action for partial rollouts and targeted flags:
 * the backend cannot resolve a user/device/geo context in its current
 * pickup-handover check, so showing the control would imply a guarantee it
 * cannot provide.
 */
export function pickupHandoverFlagEnabled(
  flag: PickupHandoverFlagSnapshot | null | undefined,
  now = Date.now(),
): boolean {
  if (!flag || flag.killSwitch) return false;

  if (flag.afterDate) {
    const after = Date.parse(flag.afterDate);
    if (Number.isFinite(after) && now >= after) return true;
  }

  if (!flag.enabled || (flag.rolloutPercentage ?? 100) < 100) return false;
  return ![flag.userIds, flag.cohorts, flag.devices, flag.geoAreas].some(
    (values) => Array.isArray(values) && values.length > 0,
  );
}

export interface IssuedPickupHandover {
  orderId: string;
  handoverCode: string;
  expiresAt: string;
}

/** Codes stay associated with one selected order and disappear at expiry. */
export function livePickupHandoverCode(
  issued: IssuedPickupHandover | null | undefined,
  orderId: string,
  now = Date.now(),
): string | null {
  if (!issued || issued.orderId !== orderId) return null;
  const expiry = Date.parse(issued.expiresAt);
  if (!Number.isFinite(expiry) || now >= expiry) return null;
  const code = issued.handoverCode.trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(code) ? code : null;
}
