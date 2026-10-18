import { describe, expect, it, vi } from 'vitest';
import { deleteBuyerAccount, type AccountDeleteStore } from './account-delete.js';

type UpdateArgs = Parameters<AccountDeleteStore['user']['update']>[0];

function fakePrisma() {
  return {
    deviceToken: { deleteMany: vi.fn(async () => ({ count: 1 })) },
    notificationPreference: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    notification: { deleteMany: vi.fn(async () => ({ count: 3 })) },
    user: { update: vi.fn(async (..._a: [UpdateArgs]) => ({ id: 'u1' })) },
  };
}

describe('deleteBuyerAccount', () => {
  it('wipes device linkage + notification rows and anonymizes contact data', async () => {
    const prisma = fakePrisma();
    await deleteBuyerAccount(prisma as unknown as AccountDeleteStore, 'u1');

    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.notificationPreference.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(prisma.user.update.mock.calls.length).toBe(1);
    const upd = prisma.user.update.mock.calls[0]?.[0];
    if (!upd) throw new Error('no update call recorded');
    expect(upd.where).toEqual({ id: 'u1' });
    expect(upd.data.deletedAt).toBeInstanceOf(Date);
    expect(upd.data.phone).toBeNull();
    expect(upd.data.name).toBeNull();
    expect(upd.data.email).toBeNull();
  });

  it('stamps deletedAt per call (not a shared constant)', async () => {
    const prisma = fakePrisma();
    await deleteBuyerAccount(prisma as unknown as AccountDeleteStore, 'u1');
    const t1 = prisma.user.update.mock.calls[0]?.[0]?.data.deletedAt;
    if (!t1) throw new Error('first update call not recorded');
    await new Promise((r) => setTimeout(r, 5));
    await deleteBuyerAccount(prisma as unknown as AccountDeleteStore, 'u2');
    const t2 = prisma.user.update.mock.calls[1]?.[0]?.data.deletedAt;
    if (!t2) throw new Error('second update call not recorded');
    expect(t2.getTime()).toBeGreaterThan(t1.getTime());
  });
});
