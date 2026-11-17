import type { AuthPayload } from '@faltu/utils/auth';
import { STORE_SCOPED_ROLES } from '@faltu/utils/auth';

export type AccountVerdict = 'ok' | 'revoked' | 'disabled' | 'role-mismatch';

/**
 * Live authorization for an already-authenticated request.
 * The role stored in the Redis session must still match the current User row.
 * Store scope also requires an active Staff row; partners must still own
 * the session's selected outlet.
 */
export function accountVerdict(
  user: AuthPayload,
  row: { deletedAt: Date | null; role: string } | null,
  staffActive: boolean,
  partnerOwnsStore: boolean,
): AccountVerdict {
  if (!row || row.deletedAt) return 'revoked';
  if (row.role !== user.role) return 'role-mismatch';
  if (STORE_SCOPED_ROLES.has(user.role)) {
    if (!user.storeId || !staffActive) return 'disabled';
  }
  if (user.role === 'partner' && (!partnerAssignmentAllowsAuthentication(user.storeId) || !partnerOwnsStore)) return 'disabled';
  return 'ok';
}


/** Partners may authenticate only while at least one owned outlet exists. */
export function partnerAssignmentAllowsAuthentication(storeId: string | null | undefined): boolean {
  return typeof storeId === 'string' && storeId.length > 0;
}
