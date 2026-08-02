import { describe, it, expect, beforeEach } from 'vitest';
import {
  AdPlatform,
  memAdsKv,
  boostSponsored,
  matchCampaigns,
  recordClick,
  recordImpressions,
  type Campaign,
} from './index.js';

function campaign(over: Partial<Campaign> = {}): Campaign {
  return {
    id: 'c1',
    brandId: 'b1',
    brandName: 'Brand',
    status: 'active',
    budgetPaisa: 100_000,
    spendPaisa: 0,
    productIds: ['sp1', 'sp2'],
    targeting: { category: 'dairy' },
    bids: { cpcPaisa: 500, cpmPaisa: 30_000 },
    createdAt: '2026-08-02T00:00:00Z',
    ...over,
  };
}

describe('matchCampaigns', () => {
  it('matches active campaigns within budget for category', () => {
    const c = campaign({});
    expect(matchCampaigns([c], { category: 'dairy' })).toHaveLength(1);
    expect(matchCampaigns([c], { category: 'snacks' })).toHaveLength(0);
  });

  it('excludes paused, exhausted, and spent-out campaigns', () => {
    expect(matchCampaigns([campaign({ status: 'paused' })], { category: 'dairy' })).toHaveLength(0);
    expect(matchCampaigns([campaign({ spendPaisa: 100_000 })], { category: 'dairy' })).toHaveLength(0);
  });

  it('keyword targeting requires query match', () => {
    const c = campaign({ targeting: { keywords: ['milk'] } });
    expect(matchCampaigns([c], { query: 'fresh milk price' })).toHaveLength(1);
    expect(matchCampaigns([c], { query: 'bread' })).toHaveLength(0);
  });
});

describe('boostSponsored', () => {
  it('inserts sponsored above organic, caps count', () => {
    const organic = [{ id: 'o1' }, { id: 'o2' }, { id: 'o3' }];
    const out = boostSponsored(organic, [campaign({})], { category: 'dairy' }, { maxSponsored: 2 });
    expect(out[0]).toMatchObject({ id: 'sp1', sponsored: true, campaignId: 'c1' });
    expect(out[1]).toMatchObject({ id: 'sp2', sponsored: true });
    expect(out[2]!.id).toBe('o1');
    expect(out[3]!.id).toBe('o2');
  });

  it('ranks by CPC bid (highest first)', () => {
    const cheap = campaign({ id: 'cheap', productIds: ['low'], bids: { cpcPaisa: 200, cpmPaisa: 1000 } });
    const rich = campaign({ id: 'rich', productIds: ['high'], bids: { cpcPaisa: 2200, cpmPaisa: 85_000 } });
    const out = boostSponsored([], [cheap, rich], { category: 'dairy' });
    expect(out[0]!.id).toBe('high');
    expect(out[1]!.id).toBe('low');
  });

  it('no sponsored without matching campaign', () => {
    const out = boostSponsored([{ id: 'o1' }], [campaign({})], { category: 'snacks' });
    expect(out).toEqual([{ id: 'o1' }]);
  });
});

describe('billing', () => {
  let kv: ReturnType<typeof memAdsKv>;

  beforeEach(() => {
    kv = memAdsKv();
  });

  it('recordClick charges CPC', async () => {
    const c = campaign({});
    await saveCampaignTest(kv, c);
    expect(await recordClick(kv, 'c1')).toBe(true);
    const after = await loadCampaignTest(kv, 'c1');
    expect(after?.spendPaisa).toBe(500);
  });

  it('click past budget exhausts campaign', async () => {
    await saveCampaignTest(kv, campaign({ budgetPaisa: 400, spendPaisa: 0 }));
    expect(await recordClick(kv, 'c1')).toBe(false);
    const after = await loadCampaignTest(kv, 'c1');
    expect(after?.status).toBe('exhausted');
  });

  it('recordImpressions charges per 1000 (CPM)', async () => {
    await saveCampaignTest(kv, campaign({}));
    expect(await recordImpressions(kv, 'c1', 2500)).toBe(true);
    const after = await loadCampaignTest(kv, 'c1');
    expect(after?.spendPaisa).toBe(30_000 * 2);
  });

  it('impressions below 1000 not billed', async () => {
    await saveCampaignTest(kv, campaign({}));
    expect(await recordImpressions(kv, 'c1', 999)).toBe(false);
  });
});

describe('AdPlatform lifecycle', () => {
  it('create → update (top-up revives exhausted) → click', async () => {
    const kv = memAdsKv();
    const ads = new AdPlatform(kv);
    const c = await ads.createCampaign({
      brandId: 'b1',
      brandName: 'Brand',
      budgetPaisa: 1_300,
      productIds: ['sp1'],
      targeting: { category: 'dairy' },
      bids: { cpcPaisa: 600, cpmPaisa: 1000 },
    });
    expect(await ads.recordClick(c.id)).toBe(true);
    expect(await ads.recordClick(c.id)).toBe(true);
    expect(await ads.recordClick(c.id)).toBe(false); // 1800 > 1300
    expect((await ads.getCampaign(c.id))?.status).toBe('exhausted');
    await ads.updateCampaign(c.id, { budgetPaisa: 5_000 });
    expect((await ads.getCampaign(c.id))?.status).toBe('active');
  });
});

// small helpers to avoid exporting internals in the public API
import { loadCampaign, saveCampaign } from './index.js';
async function loadCampaignTest(kv: ReturnType<typeof memAdsKv>, id: string) {
  return loadCampaign(kv, id);
}
async function saveCampaignTest(kv: ReturnType<typeof memAdsKv>, c: Campaign) {
  await saveCampaign(kv, c);
}
