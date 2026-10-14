import { describe, it, expect } from 'vitest';
import { pdpCtaState, pdpDiscount, splitProductName, type PdpCtaInput } from './pdpState';

const base: PdpCtaInput = {
  hasProduct: true,
  refreshing: false,
  fetchFailed: false,
  online: true,
  serviceable: true,
  pricePaisa: 6500,
  available: 10,
  cartQty: 0,
};

describe('pdpCtaState', () => {
  it('loading when product missing and fetch in flight', () => {
    const s = pdpCtaState({ ...base, hasProduct: false, refreshing: true });
    expect(s.mode).toBe('loading');
    expect(s.enabled).toBe(false);
  });

  it('error when product missing and fetch failed', () => {
    const s = pdpCtaState({ ...base, hasProduct: false, refreshing: false, fetchFailed: true });
    expect(s.mode).toBe('error');
    expect(s.enabled).toBe(false);
  });

  it('offline beats product truth', () => {
    const s = pdpCtaState({ ...base, online: false });
    expect(s.mode).toBe('offline');
    expect(s.enabled).toBe(false);
    expect(s.hint).toMatch(/offline/i);
  });

  it('unserviceable when location says false', () => {
    const s = pdpCtaState({ ...base, serviceable: false });
    expect(s.mode).toBe('unserviceable');
    expect(s.enabled).toBe(false);
  });

  it('serviceable null does not block', () => {
    expect(pdpCtaState({ ...base, serviceable: null }).mode).toBe('add');
  });

  it('price_unknown for null / zero / NaN price', () => {
    expect(pdpCtaState({ ...base, pricePaisa: null }).mode).toBe('price_unknown');
    expect(pdpCtaState({ ...base, pricePaisa: 0 }).mode).toBe('price_unknown');
    expect(pdpCtaState({ ...base, pricePaisa: NaN }).mode).toBe('price_unknown');
  });

  it('oos when available is 0, even with zero cart qty', () => {
    const s = pdpCtaState({ ...base, available: 0 });
    expect(s.mode).toBe('oos');
    expect(s.enabled).toBe(false);
    expect(s.hint).toBe('Out of stock');
  });

  it('available null = unbounded → add', () => {
    expect(pdpCtaState({ ...base, available: null }).mode).toBe('add');
  });

  it('cart line flips add → stepper, hint mirrors stock cap', () => {
    expect(pdpCtaState({ ...base, cartQty: 2 }).mode).toBe('stepper');
    const capped = pdpCtaState({ ...base, cartQty: 10, available: 10 });
    expect(capped.mode).toBe('stepper');
    expect(capped.hint).toBe('Only 10 left');
    expect(capped.enabled).toBe(true);
  });

  it('stale product stays usable when fetch failed but we have data', () => {
    const s = pdpCtaState({ ...base, fetchFailed: true });
    expect(s.mode).toBe('add');
    expect(s.enabled).toBe(true);
  });
});

describe('pdpDiscount', () => {
  it('null when no mrp/savings', () => {
    expect(pdpDiscount(6500, null, null)).toBeNull();
  });

  it('null when mrp equals price', () => {
    expect(pdpDiscount(6500, 6500, null)).toBeNull();
  });

  it('null when mrp below price (data bug), falls through to savings', () => {
    expect(pdpDiscount(6500, 5000, 500)).toEqual({ savePaisa: 500, mrpPaisa: 7000, pct: 7 });
  });

  it('mrp wins over savings when both present', () => {
    expect(pdpDiscount(8800, 9500, 9999)).toEqual({ savePaisa: 700, mrpPaisa: 9500, pct: 7 });
  });

  it('savings fallback when mrp absent', () => {
    expect(pdpDiscount(8800, null, 700)).toEqual({ savePaisa: 700, mrpPaisa: 9500, pct: 7 });
  });

  it('pct rounds (45 of 50 = 10%, 88 of 95 = 7%)', () => {
    expect(pdpDiscount(4500, 5000)?.pct).toBe(10);
    expect(pdpDiscount(8800, 9500)?.pct).toBe(7);
  });

  it('rejects non-positive price', () => {
    expect(pdpDiscount(0, 100)).toBeNull();
    expect(pdpDiscount(-1, 100)).toBeNull();
  });
});

describe('splitProductName', () => {
  it('no packSize → name untouched', () => {
    expect(splitProductName('Amul Butter 200g')).toEqual({ title: 'Amul Butter 200g', pack: null });
  });

  it('strips exact trailing pack', () => {
    expect(splitProductName('Amul Butter 200 g', '200 g')).toEqual({ title: 'Amul Butter', pack: '200 g' });
  });

  it('strips pack regardless of inner whitespace/case', () => {
    expect(splitProductName('Amul Butter 200g', '200 g')).toEqual({ title: 'Amul Butter', pack: '200 g' });
    expect(splitProductName('Amul Toned Milk 500 ML', '500 ml')).toEqual({ title: 'Amul Toned Milk', pack: '500 ml' });
  });

  it('name is only the pack → keep whole name as title', () => {
    expect(splitProductName('200 g', '200 g')).toEqual({ title: '200 g', pack: '200 g' });
  });

  it('pack not present in name → title = name', () => {
    expect(splitProductName('Amul Butter', '200 g')).toEqual({ title: 'Amul Butter', pack: '200 g' });
  });

  it('empty packSize string treated as null', () => {
    expect(splitProductName('Amul Butter 200g', '  ')).toEqual({ title: 'Amul Butter 200g', pack: null });
  });

  it('pack appearing mid-name is not stripped (only trailing)', () => {
    expect(splitProductName('Amul 200g Butter 500g', '200 g')).toEqual({
      title: 'Amul 200g Butter 500g',
      pack: '200 g',
    });
  });
});
