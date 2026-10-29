import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { canAccessOrderSecure } from './access.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    store: { findUnique: vi.fn() },
    staff: { findMany: vi.fn() },
  },
}));

import { prisma } from '@faltu/db';

describe('canAccessOrderSecure', () => {
  const order = { buyerId: 'buyer-1', storeId: 'store-1' };

  beforeEach(() => {
    vi.mocked(prisma.store.findUnique).mockReset();
    vi.mocked(prisma.staff.findMany).mockReset();
  });

  it('allows non-partner roles without a database lookup', async () => {
    expect(await canAccessOrderSecure({ sub: 'buyer-1', role: 'buyer' }, order)).toBe(true);
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });

  it('allows a partner for a store they own', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-1' } as never);
    expect(await canAccessOrderSecure({ sub: 'partner-1', role: 'partner', storeId: 'store-1' }, order)).toBe(true);
  });

  it('denies a partner with a stale or cross-partner store claim', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-2' } as never);
    expect(await canAccessOrderSecure({ sub: 'partner-1', role: 'partner', storeId: 'store-1' }, order)).toBe(false);
  });

  it('denies a partner when the store no longer exists', async () => {
    vi.mocked(prisma.store.findUnique).mockResolvedValue(null as never);
    expect(await canAccessOrderSecure({ sub: 'partner-1', role: 'partner', storeId: 'store-1' }, order)).toBe(false);
  });

  it('preserves base authorization denials', async () => {
    expect(await canAccessOrderSecure({ sub: 'buyer-2', role: 'buyer' }, order)).toBe(false);
  });

  it('denies a mapped picker whose staff row is inactive or another store', async () => {
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-1', active: false },
    ] as never);
    expect(await canAccessOrderSecure({ sub: 'p1', role: 'picker', storeId: 'store-1' }, order)).toBe(false);
  });

  it('denies a store-scoped role when no Staff assignment exists', async () => {
    vi.mocked(prisma.staff.findMany).mockResolvedValue([] as never);
    expect(await canAccessOrderSecure({ sub: 'p1', role: 'picker', storeId: 'store-1' }, order)).toBe(false);
  });

  it('denies an active staff assignment for a different store', async () => {
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-2', active: true },
    ] as never);
    expect(await canAccessOrderSecure({ sub: 'p1', role: 'picker', storeId: 'store-1' }, order)).toBe(false);
  });

  it('allows a mapped picker with an active assignment on this store', async () => {
    vi.mocked(prisma.staff.findMany).mockResolvedValue([
      { storeId: 'store-1', active: true },
    ] as never);
    expect(await canAccessOrderSecure({ sub: 'p1', role: 'picker', storeId: 'store-1' }, order)).toBe(true);
  });
});
