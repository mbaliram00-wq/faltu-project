import { describe, expect, it, vi, beforeEach } from 'vitest';
import { countStuckReturns, RETURN_STUCK_AFTER_MS } from './metrics.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    returnRequest: {
      count: vi.fn(),
    },
  },
}));

const { prisma } = await import('@faltu/db');

describe('returns metrics', () => {
  beforeEach(() => {
    vi.mocked(prisma.returnRequest.count).mockReset();
  });

  it('counts only PENDING requests older than the ageing window', async () => {
    vi.mocked(prisma.returnRequest.count).mockResolvedValue(3);
    const now = new Date('2026-10-22T10:00:00.000Z');
    const stuck = await countStuckReturns({ now });
    expect(stuck).toBe(3);
    expect(vi.mocked(prisma.returnRequest.count)).toHaveBeenCalledWith({
      where: {
        status: 'PENDING',
        createdAt: { lte: new Date(now.getTime() - RETURN_STUCK_AFTER_MS) },
      },
    });
  });

  it('honours an explicit ageing window', async () => {
    vi.mocked(prisma.returnRequest.count).mockResolvedValue(0);
    const now = new Date('2026-10-22T10:00:00.000Z');
    await countStuckReturns({ olderThanMs: 60_000, now });
    expect(vi.mocked(prisma.returnRequest.count)).toHaveBeenCalledWith({
      where: { status: 'PENDING', createdAt: { lte: new Date(now.getTime() - 60_000) } },
    });
  });

  it('reports zero when the backlog is empty', async () => {
    vi.mocked(prisma.returnRequest.count).mockResolvedValue(0);
    await expect(countStuckReturns()).resolves.toBe(0);
  });
});
