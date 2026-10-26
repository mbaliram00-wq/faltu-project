import { describe, it, expect } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { canManageStaffIdentity } from './routes.js';

describe('canManageStaffIdentity', () => {
  it('allows only administrators to link or elevate staff accounts', () => {
    const admin: AuthPayload = { sub: 'admin-1', role: 'admin' };
    const partner: AuthPayload = { sub: 'partner-1', role: 'partner', storeId: 'store-1' };
    const manager: AuthPayload = { sub: 'manager-1', role: 'manager', storeId: 'store-1' };

    expect(canManageStaffIdentity(admin)).toBe(true);
    expect(canManageStaffIdentity(partner)).toBe(false);
    expect(canManageStaffIdentity(manager)).toBe(false);
  });
});
