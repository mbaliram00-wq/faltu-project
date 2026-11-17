import { describe, expect, it } from 'vitest';
import { accountVerdict, partnerAssignmentAllowsAuthentication } from './auth-account.js';

const picker = { sub: 'p1', role: 'picker', storeId: 'store-1' };

describe('accountVerdict', () => {
  it('revokes a deleted or missing user', () => {
    expect(accountVerdict(picker, null, true, false)).toBe('revoked');
    expect(accountVerdict(picker, { deletedAt: new Date(), role: 'picker' }, true, false)).toBe('revoked');
  });

  it('rejects a session when the database role has changed', () => {
    expect(accountVerdict(picker, { deletedAt: null, role: 'buyer' }, true, false)).toBe('role-mismatch');
    expect(accountVerdict({ sub: 'a1', role: 'admin' }, { deletedAt: null, role: 'buyer' }, false, false)).toBe('role-mismatch');
  });

  it('denies store-scoped access without an active assignment', () => {
    expect(accountVerdict(picker, { deletedAt: null, role: 'picker' }, false, false)).toBe('disabled');
    expect(accountVerdict({ sub: 'p1', role: 'picker' }, { deletedAt: null, role: 'picker' }, true, false)).toBe('disabled');
  });

  it('requires partners to have an owned outlet and rejects missing store scope', () => {
    expect(accountVerdict({ sub: 'o1', role: 'partner' }, { deletedAt: null, role: 'partner' }, false, false)).toBe('disabled');
    expect(accountVerdict({ sub: 'o1', role: 'partner', storeId: 'store-1' }, { deletedAt: null, role: 'partner' }, false, false)).toBe('disabled');
    expect(partnerAssignmentAllowsAuthentication(undefined)).toBe(false);
    expect(partnerAssignmentAllowsAuthentication(null)).toBe(false);
    expect(partnerAssignmentAllowsAuthentication('store-1')).toBe(true);
  });

  it('allows an active assignment and ignores a stale partner store claim', () => {
    expect(accountVerdict(picker, { deletedAt: null, role: 'picker' }, true, false)).toBe('ok');
    expect(accountVerdict({ sub: 'o1', role: 'partner', storeId: 'store-9' }, { deletedAt: null, role: 'partner' }, false, false)).toBe('disabled');
    expect(accountVerdict({ sub: 'o1', role: 'partner', storeId: 'store-1' }, { deletedAt: null, role: 'partner' }, false, true)).toBe('ok');
  });
});
