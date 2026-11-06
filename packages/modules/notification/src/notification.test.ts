import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@faltu/db', () => {
  const notification = {
    create: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
  };
  const deviceToken = { upsert: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() };
  const notificationPreference = { findUnique: vi.fn(), upsert: vi.fn() };
  return { prisma: { notification, deviceToken, notificationPreference } };
});

import { prisma } from '@faltu/db';
import {
  recordNotification,
  listForUser,
  listAll,
  getById,
  markRead,
  markUnread,
  deleteForUser,
  deleteAllForUser,
  countUnread,
  markAllRead,
  upsertDeviceToken,
  deviceTokenOf,
  deleteDeviceTokenOf,
  getPreference,
  setPreference,
} from './store.js';

describe('notification store (prisma)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('records and maps content JSON', async () => {
    vi.mocked(prisma.notification.create).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'ORDER_STATUS',
      channel: 'in_app',
      status: 'PENDING',
      content: { title: 'Paid', body: 'ok', data: { orderId: 'o1' }, read: false },
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      sentAt: null,
    } as never);

    const a = await recordNotification({
      userId: 'u1',
      type: 'ORDER_STATUS',
      title: 'Paid',
      body: 'ok',
      data: { orderId: 'o1' },
    });
    expect(a.id).toBe('n1');
    expect(a.title).toBe('Paid');
    expect(a.data).toEqual({ orderId: 'o1' });
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'u1',
          channel: 'in_app',
          type: 'ORDER_STATUS',
        }),
      }),
    );
  });

  it('emits notification.created to the bus when a sink is wired (Redpanda integration)', async () => {
    vi.mocked(prisma.notification.create).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'ORDER_STATUS',
      channel: 'in_app',
      status: 'PENDING',
      content: { title: 'Paid', body: 'ok', data: {}, read: false },
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      sentAt: null,
    } as never);
    const emit = vi.fn().mockResolvedValue(undefined);
    const busEvents = { emit } as never;

    const rec = await recordNotification(
      { userId: 'u1', type: 'ORDER_STATUS', title: 'Paid', body: 'ok' },
      { busEvents },
    );

    expect(emit).toHaveBeenCalledTimes(1);
    const [event, data] = emit.mock.calls[0] as [string, Record<string, unknown>];
    expect(event).toBe('notification.created');
    expect(data.notificationId).toBe('n1');
    expect(data.userId).toBe('u1');
    expect(data.type).toBe('ORDER_STATUS');
    expect(rec.id).toBe('n1');
  });

  it('records without a bus sink — notification path must never break', async () => {
    vi.mocked(prisma.notification.create).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'ORDER_STATUS',
      channel: 'in_app',
      status: 'PENDING',
      content: { title: 'Paid', body: 'ok', data: {}, read: false },
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      sentAt: null,
    } as never);

    const rec = await recordNotification({ userId: 'u1', type: 'ORDER_STATUS', title: 'Paid', body: 'ok' });
    expect(rec.id).toBe('n1');
  });

  it('lists for user and all', async () => {
    const row = {
      id: 'n1',
      userId: 'u1',
      type: 'T',
      channel: 'in_app',
      status: 'PENDING',
      content: { title: 't', body: 'b', data: {}, read: false },
      createdAt: new Date(),
      sentAt: null,
    };
    vi.mocked(prisma.notification.findMany).mockResolvedValue([row] as never);
    expect(await listForUser('u1')).toHaveLength(1);
    expect(await listAll()).toHaveLength(1);
  });

  it('Stage 34: listForUser unreadOnly filters status ≠ READ', async () => {
    vi.mocked(prisma.notification.findMany).mockResolvedValue([] as never);
    await listForUser('u1', { limit: 10, unreadOnly: true });
    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', status: { not: 'READ' } },
      orderBy: { createdAt: 'desc' },
      take: 10,
      skip: 0,
    });
  });

  it('Stage 53: listForUser type filter', async () => {
    vi.mocked(prisma.notification.findMany).mockResolvedValue([] as never);
    await listForUser('u1', { type: 'ORDER_STATUS', limit: 5 });
    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', type: 'ORDER_STATUS' },
      orderBy: { createdAt: 'desc' },
      take: 5,
      skip: 0,
    });
  });

  it('Stage 62: listForUser offset', async () => {
    vi.mocked(prisma.notification.findMany).mockResolvedValue([] as never);
    await listForUser('u1', { limit: 10, offset: 20 });
    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      orderBy: { createdAt: 'desc' },
      take: 10,
      skip: 20,
    });
  });

  it('marks read only for owner', async () => {
    vi.mocked(prisma.notification.findUnique).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'T',
      channel: 'in_app',
      status: 'PENDING',
      content: { title: 't', body: 'b', data: {}, read: false },
      createdAt: new Date(),
      sentAt: null,
    } as never);
    vi.mocked(prisma.notification.update).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'T',
      channel: 'in_app',
      status: 'READ',
      content: { title: 't', body: 'b', data: {}, read: true },
      createdAt: new Date(),
      sentAt: new Date(),
    } as never);

    expect(await markRead('n1', 'u2')).toBeNull();
    const read = await markRead('n1', 'u1');
    expect(read?.read).toBe(true);
  });

  it('getById returns null when missing', async () => {
    vi.mocked(prisma.notification.findUnique).mockResolvedValue(null);
    expect(await getById('missing')).toBeNull();
  });

  it('countUnread uses status not READ', async () => {
    vi.mocked(prisma.notification.count).mockResolvedValue(3);
    expect(await countUnread('u1')).toBe(3);
    expect(prisma.notification.count).toHaveBeenCalledWith({
      where: { userId: 'u1', status: { not: 'READ' } },
    });
  });

  it('markAllRead updates many', async () => {
    vi.mocked(prisma.notification.updateMany).mockResolvedValue({ count: 2 } as never);
    expect(await markAllRead('u1')).toEqual({ updated: 2 });
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', status: { not: 'READ' } },
      data: expect.objectContaining({ status: 'READ' }),
    });
  });

  it('Stage 59: deleteForUser only for owner', async () => {
    vi.mocked(prisma.notification.findUnique).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'T',
      channel: 'in_app',
      status: 'PENDING',
      content: {},
      createdAt: new Date(),
      sentAt: null,
    } as never);
    vi.mocked(prisma.notification.delete).mockResolvedValue({} as never);
    expect(await deleteForUser('n1', 'u2')).toBeNull();
    expect(await deleteForUser('n1', 'u1')).toEqual({ deleted: true, id: 'n1' });
    expect(prisma.notification.delete).toHaveBeenCalledWith({ where: { id: 'n1' } });
  });

  it('Stage 65: deleteAllForUser', async () => {
    vi.mocked(prisma.notification.deleteMany).mockResolvedValue({ count: 4 } as never);
    expect(await deleteAllForUser('u1')).toEqual({ deleted: 4 });
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });

  it('Stage 60: markUnread only for owner', async () => {
    vi.mocked(prisma.notification.findUnique).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'T',
      channel: 'in_app',
      status: 'READ',
      content: { title: 't', body: 'b', data: {}, read: true },
      createdAt: new Date(),
      sentAt: new Date(),
    } as never);
    vi.mocked(prisma.notification.update).mockResolvedValue({
      id: 'n1',
      userId: 'u1',
      type: 'T',
      channel: 'in_app',
      status: 'PENDING',
      content: { title: 't', body: 'b', data: {}, read: false },
      createdAt: new Date(),
      sentAt: new Date(),
    } as never);
    expect(await markUnread('n1', 'u2')).toBeNull();
    const u = await markUnread('n1', 'u1');
    expect(u?.read).toBe(false);
  });
});

describe('device token registry (prisma)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('assigns one token to the currently authenticated account', async () => {
    vi.mocked(prisma.deviceToken.upsert).mockResolvedValue({
      id: 'dt1',
      userId: 'user-b',
      token: 'tok',
      platform: 'android',
    } as never);
    const row = await upsertDeviceToken('user-b', 'tok', 'android');
    expect(row).toMatchObject({ userId: 'user-b', token: 'tok', platform: 'android' });
    expect(prisma.deviceToken.upsert).toHaveBeenCalledWith({
      where: { token: 'tok' },
      create: { userId: 'user-b', token: 'tok', platform: 'android' },
      update: { userId: 'user-b', platform: 'android' },
    });
  });

  it('supports an account switch by transferring the unique token mapping', async () => {
    vi.mocked(prisma.deviceToken.upsert).mockResolvedValue({
      id: 'dt1',
      userId: 'user-b',
      token: 'shared-device-token',
      platform: 'android',
    } as never);
    await upsertDeviceToken('user-b', 'shared-device-token', 'android');
    expect(prisma.deviceToken.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { token: 'shared-device-token' },
      update: { userId: 'user-b', platform: 'android' },
    }));
  });

  it('resolves the latest-updated token per user', async () => {
    vi.mocked(prisma.deviceToken.findMany).mockResolvedValue([
      { id: 'dt2', userId: 'u1', token: 'newer', platform: null },
    ] as never);
    const row = await deviceTokenOf('u1');
    expect(row?.token).toBe('newer');
    expect(prisma.deviceToken.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      orderBy: { updatedAt: 'desc' },
      take: 1,
    });
  });

  it('returns null when user has no tokens', async () => {
    vi.mocked(prisma.deviceToken.findMany).mockResolvedValue([] as never);
    expect(await deviceTokenOf('nobody')).toBeNull();
  });

  it('removes only the registration owned by the authenticated user', async () => {
    vi.mocked(prisma.deviceToken.deleteMany).mockResolvedValue({ count: 0 } as never);
    await expect(deleteDeviceTokenOf('user-a', 'shared-device-token')).resolves.toEqual({ deleted: 0 });
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-a', token: 'shared-device-token' },
    });
  });
});

describe('notification preference (prisma)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns defaults when no row exists', async () => {
    vi.mocked(prisma.notificationPreference.findUnique).mockResolvedValue(null);
    const p = await getPreference('u1');
    expect(p.channels).toEqual({ push: true, sms: true, email: true });
    expect(p.quietStart).toBeNull();
  });

  it('setPreference upserts and merges partial channel toggles', async () => {
    vi.mocked(prisma.notificationPreference.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.notificationPreference.upsert).mockResolvedValue({} as never);
    const p = await setPreference('u1', { channels: { sms: false }, quietStart: '22:00', quietEnd: '06:00' });
    expect(p.channels).toEqual({ push: true, sms: false, email: true });
    expect(p.quietStart).toBe('22:00');
    expect(prisma.notificationPreference.upsert).toHaveBeenCalled();
  });

  it('setPreference keeps previous values when not provided', async () => {
    vi.mocked(prisma.notificationPreference.findUnique).mockResolvedValue({
      userId: 'u1',
      channels: { push: false, sms: true, email: true },
      quietStart: '22:00',
      quietEnd: '06:00',
      timezone: 'Asia/Kolkata',
    } as never);
    vi.mocked(prisma.notificationPreference.upsert).mockResolvedValue({} as never);
    const p = await setPreference('u1', { channels: { email: false } });
    expect(p.channels).toEqual({ push: false, sms: true, email: false });
    expect(p.quietStart).toBe('22:00');
  });
});
