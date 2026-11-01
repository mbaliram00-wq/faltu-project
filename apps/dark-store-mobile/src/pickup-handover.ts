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
  if (!value) return false;
  const code = value.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return false;
  const expiresAt = Date.parse(value.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt > nowMs;
}

/**
 * Mirror the backend's context-free flag evaluation. The store client cannot
 * evaluate user/device/cohort/geo targeting, so those rollouts must stay hidden.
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

/** Roles explicitly authorized by POST /orders/:id/pickup-handover. */
export function canIssuePickupHandover(role: unknown): boolean {
  return ['admin', 'partner', 'manager', 'kitchen', 'picker', 'packer'].includes(String(role ?? '').toLowerCase());
}
