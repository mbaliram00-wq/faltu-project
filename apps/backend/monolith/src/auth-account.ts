import type { AuthPayload } from '@faltu/utils/auth';
import { STORE_SCOPED_ROLES } from '@faltu/utils/auth';

export type AccountVerdict = 'ok' | 'revoked' | 'disabled';

/**
 * Live authorization for an already-authenticated request.
 * JWT storeId is not enough: store-scoped roles need an active Staff row
 * for that store, and a partner claim must still own the store.
 */
export function accountVerdict(
  user: AuthPayload,
  row: { deletedAt: Date | null } | null,
  staffActive: boolean,
  partnerOwnsStore: boolean,
): AccountVerdict {
  if (!row || row.deletedAt) return 'revoked';
  if (STORE_SCOPED_ROLES.has(user.role)) {
    if (!user.storeId || !staffActive) return 'disabled';
  }
  if (user.role === 'partner' && user.storeId && !partnerOwnsStore) return 'disabled';
  return 'ok';
}
