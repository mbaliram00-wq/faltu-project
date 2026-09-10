import { describe, it, expect } from 'vitest';
import { perUnitPrice } from './per-unit-price.js';

describe('perUnitPrice', () => {
  it('formats kg price', () => {
    const r = perUnitPrice(12000, '1kg');
    expect(r?.label).toBe('₹120/kg');
  });
  it('formats g price normalized to kg', () => {
    const r = perUnitPrice(600, '500g');
    expect(r?.label).toBe('₹12/kg');
  });
  it('formats L price', () => {
    const r = perUnitPrice(8000, '1L');
    expect(r?.label).toBe('₹80/L');
  });
  it('formats ml price normalized to L', () => {
    const r = perUnitPrice(400, '500ml');
    expect(r?.label).toBe('₹8/L');
  });
  it('multiplies by item count', () => {
    const r = perUnitPrice(6000, '1kg', 2);
    expect(r?.label).toBe('₹120/kg');
  });
  it('returns null for non-weight/volume', () => {
    expect(perUnitPrice(5000, '1 pack')).toBeNull();
  });
  it('returns null for missing weight', () => {
    expect(perUnitPrice(5000, null)).toBeNull();
  });
  it('returns null for zero price', () => {
    expect(perUnitPrice(0, '1kg')).toBeNull();
  });
  it('keeps decimals for non-whole prices', () => {
    const r = perUnitPrice(75, '100g');
    expect(r?.label).toBe('₹7.50/kg');
  });
});
