/**
 * Mirrors the backend flag evaluation when the backend supplies no user,
 * device, cohort or geo context to the pickup-handover check. Targeted and
 * partial-rollout flags therefore stay hidden rather than promising a gate
 * that the server will not enforce for this caller.
 */
export function pickupHandoverFlagEnabled(flag: unknown, now = Date.now()): boolean {
  if (!flag || typeof flag !== 'object' || Array.isArray(flag)) return false;
  const value = flag as Record<string, unknown>;
  if (value['killSwitch'] === true) return false;

  if (typeof value['afterDate'] === 'string') {
    const after = Date.parse(value['afterDate']);
    if (Number.isFinite(after) && now >= after) return true;
  }

  if (value['enabled'] !== true) return false;
  const rollout = typeof value['rolloutPercentage'] === 'number'
    ? value['rolloutPercentage']
    : 100;
  if (!Number.isFinite(rollout) || rollout < 100) return false;

  return !['userIds', 'cohorts', 'devices', 'geoAreas'].some((key) => {
    const entries = value[key];
    return Array.isArray(entries) && entries.length > 0;
  });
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

/** Roles explicitly authorized by POST /orders/:id/pickup-handover. */
export function canIssuePickupHandover(role: unknown): boolean {
  return ['admin', 'partner', 'manager', 'kitchen', 'picker', 'packer'].includes(String(role ?? '').toLowerCase());
}
