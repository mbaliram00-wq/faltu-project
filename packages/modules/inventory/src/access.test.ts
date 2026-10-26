import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { canManageStore } from './routes.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    store: { findUnique: vi.fn() },
    staff: { findFirst: vi.fn() },
  },
}));

import { prisma } from '@faltu/db';

describe('canManageStore', () => {
  beforeEach(() => {
    vi.mocked(prisma.store.findUnique).mockReset();
  });

  it('allows admin for any store', async () => {
    expect(await canManageStore({ sub: 'a', role: 'admin' }, 'store-1')).toBe(true);
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });

  it('allows partner only for stores they own', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-1' } as never);
    expect(await canManageStore({ sub: 'partner-1', role: 'partner' }, 'store-1')).toBe(true);

    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-2' } as never);
    expect(await canManageStore({ sub: 'partner-1', role: 'partner' }, 'store-1')).toBe(false);
  });

  it('denies partner when store does not exist', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue(null as never);
    expect(await canManageStore({ sub: 'partner-1', role: 'partner' }, 'store-1')).toBe(false);
  });

  it('ignores JWT storeId claims for manager/supplier access', async () => {
    vi.mocked(prisma.staff.findFirst).mockResolvedValue(null as never);
    expect(await canManageStore({ sub: 'm', role: 'manager', storeId: 'store-1' }, 'store-1')).toBe(false);
    expect(await canManageStore({ sub: 's', role: 'supplier', storeId: 'store-1' }, 'store-1')).toBe(false);
  });

  it('allows mapped active manager or supplier for their store', async () => {
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({ id: 'staff-1' } as never);
    expect(await canManageStore({ sub: 'user-1', role: 'manager' }, 'store-1')).toBe(true);
    expect(await canManageStore({ sub: 'user-1', role: 'supplier' }, 'store-1')).toBe(true);
    expect(prisma.staff.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ storeId: 'store-1', userId: 'user-1', active: true }),
    }));
  });

  it('denies unmapped, inactive or wrong-role staff', async () => {
    vi.mocked(prisma.staff.findFirst).mockResolvedValue(null as never);
    expect(await canManageStore({ sub: 'user-1', role: 'manager' }, 'store-1')).toBe(false);
    expect(await canManageStore({ sub: 'user-1', role: 'supplier' }, 'store-1')).toBe(false);
  });

  it('denies other roles', async () => {
    expect(await canManageStore({ sub: 'b', role: 'buyer' }, 'store-1')).toBe(false);
    expect(await canManageStore({ sub: 'k', role: 'kitchen', storeId: 'store-1' }, 'store-1')).toBe(false);
  });
});
