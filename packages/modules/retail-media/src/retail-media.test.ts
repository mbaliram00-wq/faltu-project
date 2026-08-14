import { describe, it, expect } from 'vitest';
import {
  expectedImpressions,
  expectedClicks,
  expectedConversions,
  trueRoas,
  roasOverstatement,
  assertBidBand,
  RetailMediaService,
  memRetailMediaKv,
} from './index.js';

describe('billing math (CPC ₹2-22, CPM ₹120-850)', () => {
  it('projects delivery from budget', () => {
    expect(expectedImpressions(50_000_00, 120_00)).toBe(416_666); // budget 50k paisa, CPM ₹120
    expect(expectedClicks(10_000_00, 2_00)).toBe(5_000); // ₹10k at ₹2 CPC
  });

  it('validates bid bands in paisa', () => {
    expect(assertBidBand({ cpmPaisa: 120_00, cpcPaisa: 2_00 })).toBeUndefined();
    expect(() => assertBidBand({ cpmPaisa: 1_00, cpcPaisa: 2_00 })).toThrow(/cpm/i);
    expect(() => assertBidBand({ cpmPaisa: 120_00, cpcPaisa: 30_00 })).toThrow(/cpc/i);
  });

  it('conversion benchmark 3-8% vs Meta/Google 1.5-3%', () => {
    expect(expectedConversions(1_000, 0.03)).toBe(30);
    expect(expectedConversions(1_000, 0.08)).toBe(80);
  });
});

describe('ROAS (true vs platform — the 40-60% overstatement trap)', () => {
  it('true ROAS on net price, platform ROAS on MRP', () => {
    expect(trueRoas(150_000, 100_000)).toBe(1.5);
    expect(trueRoas(240_000, 100_000)).toBe(2.4);
  });

  it('quantifies the MRP overstatement', () => {
    // 50% of net price added as MRP markup → platform ROAS reads 1.5x true
    expect(roasOverstatement(100_000, 150_000)).toBe(50);
  });
});

describe('RetailMediaService (KV prototype)', () => {
  it('creates + lists campaigns for a brand', async () => {
    const svc = new RetailMediaService(memRetailMediaKv());
    const c = await svc.createCampaign({
      advertiserId: 'brand_1',
      name: 'Noice Dairy push',
      format: 'cart_injection',
      budgetPaisa: 200_000_00,
      cpcBidPaisa: 5_00,
      cpmBidPaisa: 300_00,
    });
    expect(c.status).toBe('draft');
    expect(c.format).toBe('cart_injection');
    expect((await svc.listCampaigns('brand_1')).length).toBe(1);
  });

  it('rejects out-of-band bids', async () => {
    const svc = new RetailMediaService(memRetailMediaKv());
    await expect(
      svc.createCampaign({
        advertiserId: 'brand_1',
        name: 'x',
        format: 'sponsored_search',
        budgetPaisa: 10_000_00,
        cpcBidPaisa: 1_00,
        cpmBidPaisa: 300_00,
      }),
    ).rejects.toThrow(/cpc/i);
  });

  it('campaign lifecycle: draft → active → paused → active', async () => {
    const svc = new RetailMediaService(memRetailMediaKv());
    const c = await svc.createCampaign({
      advertiserId: 'brand_1',
      name: 'x',
      format: 'brand_showcase',
      budgetPaisa: 10_000_00,
      cpcBidPaisa: 2_00,
      cpmBidPaisa: 120_00,
    });
    await svc.transition(c.id, 'active');
    expect((await svc.getCampaign(c.id))!.status).toBe('active');
    await svc.transition(c.id, 'paused');
    await svc.transition(c.id, 'active');
    expect((await svc.getCampaign(c.id))!.status).toBe('active');
  });

  it('rejects illegal transitions (paused → draft)', async () => {
    const svc = new RetailMediaService(memRetailMediaKv());
    const c = await svc.createCampaign({
      advertiserId: 'brand_1',
      name: 'x',
      format: 'push',
      budgetPaisa: 10_000_00,
      cpcBidPaisa: 2_00,
      cpmBidPaisa: 120_00,
    });
    await svc.transition(c.id, 'active');
    await svc.transition(c.id, 'paused');
    await expect(svc.transition(c.id, 'draft')).rejects.toThrow(/draft/);
  });

  it('aggregates delivery stats with true + platform ROAS', async () => {
    const svc = new RetailMediaService(memRetailMediaKv());
    const c = await svc.createCampaign({
      advertiserId: 'brand_1',
      name: 'x',
      format: 'cart_injection',
      budgetPaisa: 10_000_00,
      cpcBidPaisa: 2_00,
      cpmBidPaisa: 120_00,
    });
    await svc.transition(c.id, 'active');
    await svc.recordDelivery(c.id, {
      impressions: 100_000,
      clicks: 1_500,
      spendPaisa: 30_000_00,
      netRevenuePaisa: 150_000_00,
      mrpRevenuePaisa: 225_000_00,
    });
    const s = (await svc.campaignStats(c.id))!;
    expect(s.spendPaisa).toBe(30_000_00);
    expect(s.ctrPct).toBe(1.5);
    expect(s.trueRoas).toBe(5); // cart injection benchmark 7-12x
    expect(s.platformRoas).toBe(7.5); // MRP overstates
    expect(s.mrpOverstatementPct).toBe(50);
  });
});
