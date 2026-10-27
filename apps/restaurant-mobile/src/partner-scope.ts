/**
 * Outlet scope helpers — Swiggy partner app parity.
 *
 * Swiggy's partner board is "All Outlets": one login, many restaurants. The
 * header reads "3 Outlets Selected" with "2 Online | 1 Offline" under it, and
 * every order card names the outlet it came from.
 */

export interface OutletSummary {
  id: string;
  name: string;
  isOpen?: boolean;
  intakeMode?: string;
  location?: string | null;
  /** Admin approval stamp — null while a new restaurant waits for approval. */
  approvedAt?: string | null;
}

/** "3 Outlets Selected" (Swiggy's header). */
export function outletScopeTitle(selected: number): string {
  return selected === 1 ? '1 Outlet Selected' : `${selected} Outlets Selected`;
}

/** "2 Online | 1 Offline" (Swiggy's sub-line). */
export function outletScopeStatus(outlets: OutletSummary[], selectedIds: string[]): string {
  const scope = outlets.filter((o) => selectedIds.includes(o.id));
  const online = scope.filter((o) => o.isOpen).length;
  const offline = scope.length - online;
  const parts: string[] = [];
  if (online > 0) parts.push(`${online} Online`);
  if (offline > 0) parts.push(`${offline} Offline`);
  return parts.join(' | ');
}

/** Swiggy prints the outlet address in caps under the order card. */
export function outletAddressLine(outlet?: OutletSummary | null): string {
  if (!outlet) return '';
  const location = (outlet.location ?? '').trim();
  return (location || outlet.name || '').toUpperCase();
}

/** A self-registered restaurant waits for an admin stamp before it can trade. */
export function outletApprovalLabel(approvedAt?: string | null): 'Approved' | 'Pending approval' {
  return approvedAt ? 'Approved' : 'Pending approval';
}

/** Outlets the board should show: the selection, or every outlet when empty. */
export function scopedOutletIds(outlets: OutletSummary[], selectedIds: string[]): string[] {
  if (selectedIds.length === 0) return outlets.map((o) => o.id);
  return selectedIds.filter((id) => outlets.some((o) => o.id === id));
}
