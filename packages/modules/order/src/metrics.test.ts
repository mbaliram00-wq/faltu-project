import { describe, expect, it, vi, beforeEach } from 'vitest';
import { countGrocerySubstitutionWindow, SUBSTITUTION_WINDOW_MS } from './metrics.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    order: { count: vi.fn() },
    orderItem: { findMany: vi.fn() },
  },
}));

const { prisma } = await import('@faltu/db');

describe('order metrics — substitution window', () => {
  beforeEach(() => {
    vi.mocked(prisma.order.count).mockReset();
    vi.mocked(prisma.orderItem.findMany).mockReset();
  });

  it('counts grocery orders (store.cuisine null) created in the window', async () => {
    vi.mocked(prisma.order.count).mockResolvedValue(10);
    vi.mocked(prisma.orderItem.findMany).mockResolvedValue([]);
    const now = new Date('2026-10-22T10:00:00.000Z');
    const out = await countGrocerySubstitutionWindow({ now });
    expect(out).toEqual({ created: 10, substituted: 0, windowMs: SUBSTITUTION_WINDOW_MS });
    expect(vi.mocked(prisma.order.count)).toHaveBeenCalledWith({
      where: { createdAt: { gte: new Date(now.getTime() - SUBSTITUTION_WINDOW_MS) }, store: { cuisine: null } },
    });
  });

  it('counts an order with several swapped lines once', async () => {
    vi.mocked(prisma.order.count).mockResolvedValue(4);
    vi.mocked(prisma.orderItem.findMany).mockResolvedValue([
      { orderId: 'o1' },
      { orderId: 'o1' },
      { orderId: 'o2' },
    ] as unknown as Awaited<ReturnType<typeof prisma.orderItem.findMany>>);
    const out = await countGrocerySubstitutionWindow();
    expect(out.substituted).toBe(2);
    expect(vi.mocked(prisma.orderItem.findMany)).toHaveBeenCalledWith({
      where: {
        substituteOfProductId: { not: null },
        order: { createdAt: { gte: expect.any(Date) }, store: { cuisine: null } },
      },
      distinct: ['orderId'],
      select: { orderId: true },
    });
  });

  it('honours an explicit window', async () => {
    vi.mocked(prisma.order.count).mockResolvedValue(0);
    vi.mocked(prisma.orderItem.findMany).mockResolvedValue([]);
    const now = new Date('2026-10-22T10:00:00.000Z');
    const out = await countGrocerySubstitutionWindow({ windowMs: 300_000, now });
    expect(out.windowMs).toBe(300_000);
    expect(vi.mocked(prisma.order.count)).toHaveBeenCalledWith({
      where: { createdAt: { gte: new Date(now.getTime() - 300_000) }, store: { cuisine: null } },
    });
  });
});
