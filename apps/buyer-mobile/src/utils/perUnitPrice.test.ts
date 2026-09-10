import { describe, expect, it } from 'vitest';
import { perUnitPrice } from './perUnitPrice';

describe('perUnitPrice', () => {
  it('returns null for zero paisa', () => {
    expect(perUnitPrice(0, '500g')).toBe(null);
  });

  it('returns null for negative paisa', () => {
    expect(perUnitPrice(-100, '500g')).toBe(null);
  });

  it('returns null for zero itemCount', () => {
    expect(perUnitPrice(500, '500g', 0)).toBe(null);
  });

  it('returns null for null weight', () => {
    expect(perUnitPrice(500, null)).toBe(null);
  });

  it('returns null for undefined weight', () => {
    expect(perUnitPrice(500, undefined)).toBe(null);
  });

  it('returns null for empty string weight', () => {
    expect(perUnitPrice(500, '')).toBe(null);
  });

  it('returns null for unparseable weight', () => {
    expect(perUnitPrice(500, '1 piece', 1)).toBe(null);
    expect(perUnitPrice(500, '500', 1)).toBe(null);
    expect(perUnitPrice(500, 'something', 1)).toBe(null);
  });

  it('returns null for zero amount', () => {
    expect(perUnitPrice(500, '0kg')).toBe(null);
  });

  it('parses grams to per kg', () => {
    const r = perUnitPrice(5000, '500g');
    expect(r).not.toBe(null);
    expect(r!.baseUnit).toBe('kg');
    expect(r!.perBasePaisa).toBe(10000); // 5000 paisa / 0.5 kg = 10000 paisa/kg
  });

  it('negative amount string is treated as positive (leading - ignored by \\d+)', () => {
    const r = perUnitPrice(500, '-500g');
    expect(r).not.toBe(null);
    expect(r!.perBasePaisa).toBe(1000); // 500 / 0.5 = 1000 paisa/kg
  });

  it('converts grams to per kg', () => {
    const r = perUnitPrice(5000, '500g');
    expect(r).not.toBe(null);
    expect(r!.baseUnit).toBe('kg');
    expect(r!.perBasePaisa).toBe(10000); // 5000 paisa / 0.5 kg = 10000 paisa/kg
  });

  it('handles kg directly', () => {
    const r = perUnitPrice(10000, '1kg');
    expect(r).not.toBe(null);
    expect(r!.baseUnit).toBe('kg');
    expect(r!.perBasePaisa).toBe(10000);
  });

  it('converts ml to per L', () => {
    const r = perUnitPrice(2000, '500ml');
    expect(r).not.toBe(null);
    expect(r!.baseUnit).toBe('L');
    expect(r!.perBasePaisa).toBe(4000); // 2000 / 0.5L = 4000 paisa/L
  });

  it('handles L directly', () => {
    const r = perUnitPrice(8000, '1L');
    expect(r).not.toBe(null);
    expect(r!.baseUnit).toBe('L');
    expect(r!.perBasePaisa).toBe(8000);
  });

  it('scales by itemCount', () => {
    const r = perUnitPrice(5000, '500g', 2);
    expect(r).not.toBe(null);
    expect(r!.perBasePaisa).toBe(20000); // (5000 * 2) / 0.5 = 20000 paisa/kg
  });

  it('rounds perBasePaisa', () => {
    const r = perUnitPrice(3333, '100g');
    expect(r).not.toBe(null);
    expect(r!.perBasePaisa).toBe(33330); // (3333 * 1) / 0.1 = 33330
  });

  it('formats label with ₹ symbol', () => {
    const r = perUnitPrice(10000, '1kg');
    expect(r!.label).toBe('₹100/kg');
  });

  it('formats label with 2 decimal places for small amounts', () => {
    const r = perUnitPrice(5000, '1kg');
    expect(r!.label).toBe('₹50.00/kg');
  });

  it('handles decimal amounts', () => {
    const r = perUnitPrice(1500, '1.5kg');
    expect(r).not.toBe(null);
    expect(r!.perBasePaisa).toBe(1000);
  });

  it('is case-insensitive for unit', () => {
    const r = perUnitPrice(10000, '1KG');
    expect(r).not.toBe(null);
    expect(r!.baseUnit).toBe('kg');
  });
});
