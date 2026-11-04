import { beforeEach, describe, it, expect, vi } from 'vitest';

const db = vi.hoisted(() => ({
  product: { findFirst: vi.fn() },
  adCampaign: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
}));
vi.mock('@faltu/db', () => ({ prisma: db }));

import { createCampaign, rankCampaigns, relevanceOf, RELEVANCE_CAP } from './service.js';

const CAMPAIGNS = [
  { id: 'c-high-bid', productId: 'p1', bidPaisa: 500_000 },
  { id: 'c-low-bid', productId: 'p2', bidPaisa: 50_000 },
];

describe('relevanceOf', () => {
  it('is the click share of impressions', () => {
    expect(relevanceOf({ impression: 100, click: 10 })).toBeCloseTo(0.1);
  });

  it('is zero with no impressions', () => {
    expect(relevanceOf({ impression: 0, click: 0 })).toBe(0);
    expect(relevanceOf(undefined)).toBe(0);
  });

  it('never exceeds the cap', () => {
    expect(relevanceOf({ impression: 10, click: 50 })).toBe(RELEVANCE_CAP);
  });
});

describe('rankCampaigns', () => {
  it('a zero-relevance campaign scores 0 even at the top bid', () => {
    const ranked = rankCampaigns(CAMPAIGNS, {
      storeId: 's1',
      counts: { 'c-high-bid': { impression: 1000, click: 0 }, 'c-low-bid': { impression: 10, click: 5 } },
    });
    expect(ranked[0]?.campaignId).toBe('c-low-bid');
    expect(ranked[1]?.score).toBe(0);
  });

  it('a higher bid wins at equal relevance', () => {
    const ranked = rankCampaigns(CAMPAIGNS, {
      storeId: 's1',
      counts: { 'c-high-bid': { impression: 10, click: 5 }, 'c-low-bid': { impression: 10, click: 5 } },
    });
    expect(ranked.map((r) => r.campaignId)).toEqual(['c-high-bid', 'c-low-bid']);
    expect(ranked[0]?.score).toBe(250_000);
  });

  it('Redis down (no counters) still returns a bid-ordered list', () => {
    const ranked = rankCampaigns(CAMPAIGNS, { storeId: 's1' });
    expect(ranked.map((r) => r.campaignId)).toEqual(['c-high-bid', 'c-low-bid']);
    expect(ranked.every((r) => r.score === 0)).toBe(true);
  });
});


describe('createCampaign store integrity', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('rejects a product that does not belong to the campaign store', async () => {
    db.product.findFirst.mockResolvedValue(null);
    await expect(createCampaign({ storeId: 'store-a', productId: 'product-b', bidPaisa: 100 }))
      .rejects.toMatchObject({ message: 'Product in campaign store' });
    expect(db.product.findFirst).toHaveBeenCalledWith({
      where: { id: 'product-b', storeId: 'store-a' },
      select: { id: true },
    });
    expect(db.adCampaign.create).not.toHaveBeenCalled();
  });

  it('creates a campaign only after the product/store pair is confirmed', async () => {
    db.product.findFirst.mockResolvedValue({ id: 'product-a' });
    db.adCampaign.create.mockResolvedValue({
      id: 'campaign-a', storeId: 'store-a', productId: 'product-a',
      bidPaisa: 100, status: 'DRAFT', createdAt: new Date('2026-11-04T00:00:00.000Z'),
    });
    const result = await createCampaign({ storeId: 'store-a', productId: 'product-a', bidPaisa: 100 });
    expect(result.storeId).toBe('store-a');
    expect(db.adCampaign.create).toHaveBeenCalledWith({
      data: { storeId: 'store-a', productId: 'product-a', bidPaisa: 100 },
    });
  });
});
