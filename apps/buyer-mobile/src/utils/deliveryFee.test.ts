import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CITY_SLUG,
  cityFee,
  effectiveDeliveryFeePaisa,
  freeDeliveryGapPaisa,
} from './deliveryFee';

const CITY = { deliveryFeePaisa: 2900, freeDeliveryAbovePaisa: 19900 };

describe('deliveryFee', () => {
  it('server default city slug matches the monolith default', () => {
    expect(DEFAULT_CITY_SLUG).toBe('gurgaon');
  });

  it('cityFee(null) → unknown, never a zero fee', () => {
    expect(cityFee(null)).toBeNull();
    expect(effectiveDeliveryFeePaisa(10_000, cityFee(null))).toBeNull();
  });

  it('charges the base fee below the free-delivery threshold', () => {
    expect(effectiveDeliveryFeePaisa(4500, CITY)).toBe(2900);
  });

  it('free exactly at the threshold', () => {
    expect(effectiveDeliveryFeePaisa(19_900, CITY)).toBe(0);
    expect(effectiveDeliveryFeePaisa(19_901, CITY)).toBe(0);
  });

  it('one paisa below the threshold still pays', () => {
    expect(effectiveDeliveryFeePaisa(19_899, CITY)).toBe(2900);
  });

  it('threshold 0 disables free delivery (server semantics)', () => {
    const fee = { deliveryFeePaisa: 2900, freeDeliveryAbovePaisa: 0 };
    expect(effectiveDeliveryFeePaisa(999_999, fee)).toBe(2900);
  });

  it('zero base fee is always free', () => {
    const fee = { deliveryFeePaisa: 0, freeDeliveryAbovePaisa: 19_900 };
    expect(effectiveDeliveryFeePaisa(100, fee)).toBe(0);
  });

  it('free-delivery gap closes at the threshold', () => {
    expect(freeDeliveryGapPaisa(4500, CITY)).toBe(19_900 - 4500);
    expect(freeDeliveryGapPaisa(19_900, CITY)).toBe(0);
    expect(freeDeliveryGapPaisa(4500, null)).toBe(0);
    expect(freeDeliveryGapPaisa(4500, { deliveryFeePaisa: 0, freeDeliveryAbovePaisa: 19_900 })).toBe(0);
  });

  it('negative subtotals cannot unlock free delivery', () => {
    expect(effectiveDeliveryFeePaisa(-1, CITY)).toBe(2900);
  });
});
