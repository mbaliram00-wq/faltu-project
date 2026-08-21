import { describe, it, expect } from 'vitest';
import { grossMarginPct, mixShare, categoryMix, salesMixFromItems, PrivateLabelService, memPrivateLabelKv } from './index.js';

describe('grossMarginPct (spec: 25-40% vs 9% third-party)', () => {
  it('paisa-exact margin math', () => {
    expect(grossMarginPct(7_500, 10_000)).toBe(25); // 25% target band floor
    expect(grossMarginPct(6_000, 10_000)).toBe(40); // band ceiling
    expect(grossMarginPct(9_000, 10_000)).toBe(10);
  });

  it('flags below/above the target band', () => {
    expect(grossMarginPct(6_000, 10_000) >= 25 && grossMarginPct(6_000, 10_000) <= 40).toBe(true);
    expect(grossMarginPct(8_500, 10_000)).toBeLessThan(25); // too thin
    expect(grossMarginPct(5_000, 10_000)).toBeGreaterThan(40); // above band — renegotiate
  });
});

describe('mixShare (Noice benchmark: 25% private label mix)', () => {
  it('share of sales from private labels', () => {
    expect(mixShare(2_500_000, 10_000_000)).toBe(25);
    expect(mixShare(0, 10_000_000)).toBe(0);
  });

  it('per-category mix', () => {
    const mix = categoryMix({
      staples: { brandPaisa: 3_000, totalPaisa: 10_000 },
      dairy: { brandPaisa: 500, totalPaisa: 5_000 },
    });
    expect(mix.staples).toBe(30);
    expect(mix.dairy).toBe(10);
  });
});

describe('PrivateLabelService (KV prototype)', () => {
  it('registers a white-label brand (contract manufacturer)', async () => {
    const svc = new PrivateLabelService(memPrivateLabelKv());
    const brand = await svc.registerBrand({
      name: 'Noice',
      manufacturer: 'Instamart Contract Mfg',
      categories: ['staples', 'dairy'],
    });
    expect(brand.status).toBe('active');
    expect(brand.categories).toEqual(['staples', 'dairy']);
    expect((await svc.listBrands()).length).toBe(1);
  });

  it('tags catalog products with cost/list and computes margin', async () => {
    const svc = new PrivateLabelService(memPrivateLabelKv());
    const brand = await svc.registerBrand({ name: 'Relish', manufacturer: 'M1', categories: ['dairy'] });
    const o = await svc.tagProduct({
      productId: 'p1',
      brandId: brand.id,
      category: 'dairy',
      costPaisa: 7_500,
      listPricePaisa: 10_000,
    });
    expect(o.marginPct).toBe(25);
    expect((await svc.getOverlay('p1'))?.brandId).toBe(brand.id);
  });

  it('rejects negative-margin tagging (never price under cost)', async () => {
    const svc = new PrivateLabelService(memPrivateLabelKv());
    const brand = await svc.registerBrand({ name: 'B', manufacturer: 'M', categories: ['staples'] });
    await expect(
      svc.tagProduct({
        productId: 'p9',
        brandId: brand.id,
        category: 'staples',
        costPaisa: 11_000,
        listPricePaisa: 10_000,
      }),
    ).rejects.toThrow(/cost/);
  });

  it('aggregates margin stats per brand', async () => {
    const svc = new PrivateLabelService(memPrivateLabelKv());
    const brand = await svc.registerBrand({ name: 'Noice', manufacturer: 'M', categories: ['staples'] });
    await svc.tagProduct({
      productId: 'p1',
      brandId: brand.id,
      category: 'staples',
      costPaisa: 7_500,
      listPricePaisa: 10_000,
    });
    await svc.tagProduct({
      productId: 'p2',
      brandId: brand.id,
      category: 'staples',
      costPaisa: 6_000,
      listPricePaisa: 10_000,
    });
    const stats = (await svc.marginStats(brand.id))!;
    expect(stats.count).toBe(2);
    expect(stats.avgMarginPct).toBe(33); // round((25+40)/2)
    expect(stats.listTotalPaisa).toBe(20_000);
    expect(stats.marginTotalPaisa).toBe(6_500);
  });

  it('lists overlays by category', async () => {
    const svc = new PrivateLabelService(memPrivateLabelKv());
    const brand = await svc.registerBrand({
      name: 'Noice',
      manufacturer: 'M',
      categories: ['staples', 'home_cleaning'],
    });
    await svc.tagProduct({
      productId: 'p1',
      brandId: brand.id,
      category: 'staples',
      costPaisa: 5_000,
      listPricePaisa: 8_000,
    });
    await svc.tagProduct({
      productId: 'p2',
      brandId: brand.id,
      category: 'home_cleaning',
      costPaisa: 3_000,
      listPricePaisa: 5_000,
    });
    const staples = await svc.overlaysByCategory('staples');
    expect(staples.map((o) => o.productId)).toEqual(['p1']);
  });
});

describe('salesMixFromItems', () => {
  const items = [
    { productId: 'pl-1', category: 'staples', quantity: 2, unitPricePaisa: 10_000 },
    { productId: 'tp-1', category: 'staples', quantity: 1, unitPricePaisa: 15_000 },
    { productId: 'pl-2', category: 'dairy', quantity: 3, unitPricePaisa: 5_000 },
    { productId: 'tp-2', category: null, quantity: 1, unitPricePaisa: 7_000 },
  ];
  const isBrand = (id: string) => id.startsWith('pl-');

  it('splits brand vs total paisa per category', () => {
    expect(salesMixFromItems(items, isBrand)).toEqual({
      staples: { brandPaisa: 20_000, totalPaisa: 35_000 },
      dairy: { brandPaisa: 15_000, totalPaisa: 15_000 },
      unknown: { brandPaisa: 0, totalPaisa: 7_000 },
    });
  });

  it('buckets uncategorized products separately from named categories', () => {
    const mix = salesMixFromItems(items, isBrand);
    expect(mix['unknown']).toEqual({ brandPaisa: 0, totalPaisa: 7_000 });
    expect(Object.keys(mix)).toHaveLength(3);
  });

  it('empty order window → empty mix', () => {
    expect(salesMixFromItems([], isBrand)).toEqual({});
  });
});
