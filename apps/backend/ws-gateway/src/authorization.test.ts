import { describe, expect, it, vi } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { isConnectionAuthorized, type SessionEntitlementReader } from './authorization.js';

const user: AuthPayload = {
  sub: 'user-1',
  role: 'picker',
  storeId: 'store-1',
  jti: 'family-1',
  sessionId: 'session-hash-1',
};

function makeReader(overrides: Partial<SessionEntitlementReader> = {}) {
  const reader: SessionEntitlementReader = {
    getSessionRecord: vi.fn(async () => JSON.stringify({
      sub: 'user-1',
      role: 'picker',
      storeId: 'store-1',
      jti: 'family-1',
      restricted: false,
    })),
    isSessionRevoked: vi.fn(async () => false),
    findUser: vi.fn(async () => ({ role: 'picker', deletedAt: null })),
    hasActiveStaffAssignment: vi.fn(async () => true),
    ownsStore: vi.fn(async () => true),
    ...overrides,
  };
  return reader;
}

describe('isConnectionAuthorized', () => {
  it('allows a live session with an active matching staff assignment', async () => {
    await expect(isConnectionAuthorized(user, makeReader())).resolves.toBe(true);
  });

  it('rejects a missing session, revoked family, or deleted account', async () => {
    await expect(isConnectionAuthorized(user, makeReader({
      getSessionRecord: async () => null,
    })).then(Boolean)).resolves.toBe(false);
    await expect(isConnectionAuthorized(user, makeReader({
      isSessionRevoked: async () => true,
    }))).resolves.toBe(false);
    await expect(isConnectionAuthorized(user, makeReader({
      findUser: async () => ({ role: 'picker', deletedAt: new Date() }),
    }))).resolves.toBe(false);
  });

  it('rejects a changed database role or stale session claims', async () => {
    await expect(isConnectionAuthorized(user, makeReader({
      findUser: async () => ({ role: 'admin', deletedAt: null }),
    }))).resolves.toBe(false);
    await expect(isConnectionAuthorized(user, makeReader({
      getSessionRecord: async () => JSON.stringify({
        sub: 'user-1', role: 'picker', storeId: 'store-2', jti: 'family-1',
      }),
    }))).resolves.toBe(false);
  });

  it('rejects deactivated, unlinked, or reassigned staff', async () => {
    await expect(isConnectionAuthorized(user, makeReader({
      hasActiveStaffAssignment: async () => false,
    }))).resolves.toBe(false);
    await expect(isConnectionAuthorized({ ...user, storeId: undefined }, makeReader())).resolves.toBe(false);
  });

  it('rejects partner sockets after ownership is removed', async () => {
    const partner = { ...user, role: 'partner', storeId: 'store-1' };
    await expect(isConnectionAuthorized(partner, makeReader({
      getSessionRecord: async () => JSON.stringify({
        sub: 'user-1', role: 'partner', storeId: 'store-1', jti: 'family-1',
      }),
      findUser: async () => ({ role: 'partner', deletedAt: null }),
      ownsStore: async () => false,
    }))).resolves.toBe(false);
  });

  it('fails closed when a dependency fails', async () => {
    await expect(isConnectionAuthorized(user, makeReader({
      hasActiveStaffAssignment: async () => { throw new Error('database unavailable'); },
    }))).rejects.toThrow('database unavailable');
  });
});
