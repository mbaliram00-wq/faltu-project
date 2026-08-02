import { describe, it, expect } from 'vitest';
import {
  premiumPrice,
  curatedSection,
  aovStats,
  aovLift,
  GourmetService,
  memGourmetKv,
} from './index.js';

describe('premiumPrice', () => {
  it('20-30% above mass-market, paisa-exact', () => {
    expect(premiumPrice(10_000, 25)).toBe(12_500);
    expect(premiumPrice(5_550, 20)).toBe(6_660);
  });
});

describe('curatedSection', () => {
  const products = [
    { id: 'p1', name: 'Imported Cheese', pricePaisa: 30_000, sales30d: 10, rating: 4.5 },
    { id: 'p2', name: 'Organic Honey', pricePaisa: 8_000, sales30d: 50, rating: 4.8 },
    { id: 'p3', name: 'Truffle Oil', pricePaisa: 40_000, sales30d: 5, rating: 4.2 },
  ];

  it('sorts by overlay rank with premium prices', async () => {
    const svc = new GourmetService(memGourmetKv());
    await svc.curate({ productId: 'p3', rank: 1, badge: 'signature' });
    await svc.curate({ productId: 'p1', rank: 2 });
    const p3 = (await svc.getOverlay('p3'))!;
    const section = curatedSection(products, { p3, p1: (await svc.getOverlay('p1'))! }, { premiumPct: 25 });
    expect(section[0]!.id).toBe('p3');
    expect(section[0]!.badge).toBe('signature');
    expect(section[0]!.pricePaisa).toBe(50_000); // 40k × 1.25
    expect(section[0]!.premium).toBe(true);
    // uncurated p2 falls back to sales×rating rank + premium price
    expect(section.find((s) => s.id === 'p2')?.premium).toBe(false);
    expect(section.find((s) => s.id === 'p2')?.pricePaisa).toBe(10_000);
  });
});

describe('aov tracking', () => {
  const events = [
    { basketPaisa: 12_000, hasGourmet: true, at: '2026-08-01T00:00:00Z' },
    { basketPaisa: 8_000, hasGourmet: true, at: '2026-08-01T01:00:00Z' },
    { basketPaisa: 5_000, hasGourmet: false, at: '2026-08-01T02:00:00Z' },
    { basketPaisa: 6_000, hasGourmet: false, at: '2026-08-01T03:00:00Z' },
  ];

  it('computes cohort averages', () => {
    const s = aovStats(events);
    expect(s.gourmet.averagePaisa).toBe(10_000);
    expect(s.standard.averagePaisa).toBe(5_500);
    expect(s.gourmet.count).toBe(2);
  });

  it('lift ≈ +82% for gourmet cohort here', () => {
    const s = aovStats(events);
    expect(aovLift(s.gourmet, s.standard)).toBe(82);
  });

  it('zero lift without standard data', () => {
    expect(aovLift({ count: 2, totalPaisa: 20_000, averagePaisa: 10_000 }, { count: 0, totalPaisa: 0, averagePaisa: 0 })).toBe(0);
  });
});
