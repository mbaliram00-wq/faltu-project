import { STORE_SCOPED_ROLES, type AuthPayload } from '@faltu/utils/auth';

interface StoredSession {
  sub?: unknown;
  role?: unknown;
  storeId?: unknown;
  jti?: unknown;
  restricted?: unknown;
}

/** Narrow read surface so the authorization decision is deterministic and testable. */
export interface SessionEntitlementReader {
  getSessionRecord(sessionId: string): Promise<string | null>;
  isSessionRevoked(jti: string): Promise<boolean>;
  findUser(userId: string): Promise<{ role: string; deletedAt: Date | null } | null>;
  hasActiveStaffAssignment(userId: string, role: string, storeId: string): Promise<boolean>;
  ownsStore(userId: string, storeId: string): Promise<boolean>;
}

/**
 * Revalidate the exact opaque session and its current database entitlement.
 * Every dependency is awaited; callers must treat thrown errors as denial.
 */
export async function isConnectionAuthorized(
  user: AuthPayload,
  reader: SessionEntitlementReader,
): Promise<boolean> {
  if (!user.sub || !user.role || !user.sessionId || !user.jti) return false;

  const [rawSession, revoked, account] = await Promise.all([
    reader.getSessionRecord(user.sessionId),
    reader.isSessionRevoked(user.jti),
    reader.findUser(user.sub),
  ]);

  if (!rawSession || revoked || !account || account.deletedAt || account.role !== user.role) {
    return false;
  }

  let session: StoredSession;
  try {
    session = JSON.parse(rawSession) as StoredSession;
  } catch {
    return false;
  }

  // A session update (role/store switch), rotation, deletion or revocation
  // must not leave the old socket operating with cached claims.
  if (
    session.sub !== user.sub ||
    (session.role ?? 'buyer') !== user.role ||
    (session.storeId ?? undefined) !== (user.storeId ?? undefined) ||
    (session.jti ?? user.sessionId) !== user.jti ||
    (session.restricted === true) !== (user.restricted === true)
  ) {
    return false;
  }

  if (STORE_SCOPED_ROLES.has(user.role)) {
    if (!user.storeId) return false;
    if (!(await reader.hasActiveStaffAssignment(user.sub, user.role, user.storeId))) return false;
  }

  if (user.role === 'partner') {
    if (!user.storeId || !(await reader.ownsStore(user.sub, user.storeId))) return false;
  }

  return true;
}
