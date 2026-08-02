import { describe, it, expect } from 'vitest';
import {
  recommendListPrice,
  marginOn,
  planPrivateLabelAssortment,
  privateLabelMix,
  PrivateLabelService,
  memPlKv,
  PL_CATEGORIES,
} from './index.js';

describe('margin math', () => {
  it('recommendListPrice hits target margin', () => {
    const r = recommendListPrice(6500, 35); // ₹65 cost, 35% target
    expect(marginOn(r.listPaisa, 6500)).toBeGreaterThanOrEqual(35);
    expect(marginOn(r.listPaisa, 6500)).toBeLessThanOrEqual(35.5);
  });

  it('marginOn round-trips', () => {
    expect(marginOn(10_000, 7_000)).toBe(30);
    expect(marginOn(10_000, 10_000)).toBe(0);
  });

  it('never zeroes out price', () => {
    expect(recommendListPrice(1, 99).listPaisa).toBeGreaterThan(0);
  });
});

describe('planPrivateLabelAssortment', () => {
  const products = [
    { id: 'p1', name: 'Atta 5kg', category: 'staples', pricePaisa: 20_000 },
    { id: 'p2', name: 'Milk 1L', category: 'dairy', pricePaisa: 6_000 },
    { id: 'p3', name: 'Dishwash', category: 'home-cleaning', pricePaisa: 12_000 },
    { id: 'p4', name: 'Chips', category: 'snacks', pricePaisa: 3_000 },
  ];

  it('selects top-sellers from PL categories only', () => {
    const plan = planPrivateLabelAssortment({
      products,
      sales: { p4: 999, p2: 500, p3: 300, p1: 200 },
    });
    expect(plan.map((r) => r.productId)).toEqual(['p2', 'p3', 'p1']);
    expect(plan.every((r) => PL_CATEGORIES.includes(r.category))).toBe(true);
    expect(plan[0]!.unitsSold).toBe(500);
  });

  it('computes margin lift over current', () => {
    const plan = planPrivateLabelAssortment({
      products: [{ id: 'p1', name: 'Atta', category: 'staples', pricePaisa: 20_000 }],
      sales: { p1: 10 },
      targetMarginPct: 40,
      costFactor: 0.7,
    });
    const row = plan[0]!;
    expect(row.costEstimatePaisa).toBe(14_000);
    expect(row.currentMarginPct).toBe(30);
    expect(row.marginLiftPct).toBeGreaterThan(0);
    expect(row.recommendedPaisa).toBeGreaterThanOrEqual(23_334);
  });

  it('respects targetCount', () => {
    const plan = planPrivateLabelAssortment({ products, sales: { p1: 1, p2: 2, p3: 3 }, targetCount: 2 });
    expect(plan).toHaveLength(2);
  });
});

describe('privateLabelMix', () => {
  it('25% mix target check', () => {
    const products = Array.from({ length: 40 }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      category: 'staples',
      pricePaisa: 1000,
    }));
    const plIds = new Set(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9']);
    expect(privateLabelMix(products, plIds)).toBe(25);
  });
});

describe('PrivateLabelService', () => {
  it('registers + reads meta', async () => {
    const kv = memPlKv();
    const svc = new PrivateLabelService(kv);
    await svc.register({ productId: 'p1', costPaisa: 6500 });
    const meta = await svc.getMeta('p1');
    expect(meta?.brand).toBe('WerOne');
    expect(meta?.costPaisa).toBe(6500);
    expect(await svc.getMeta('ghost')).toBeNull();
  });
});
