import { describe, it, expect } from 'vitest';
import { restaurantStatus } from '../utils/restaurantStatus';

describe('restaurantStatus', () => {
  it('returns closed when serviceable=false and no delivery info', () => {
    const s = restaurantStatus({ deliveryInfo: null, cityConfig: null, serviceable: false });
    expect(s.isOpen).toBe(false);
    expect(s.serviceableLabel).toBe('Store closed');
  });

  it('returns open when serviceable=true', () => {
    const s = restaurantStatus({ deliveryInfo: null, cityConfig: null, serviceable: true });
    expect(s.isOpen).toBe(true);
    expect(s.serviceableLabel).toBe('Open now');
  });

  it('eta label from delivery', () => {
    const s = restaurantStatus({
      deliveryInfo: { openNow: true, etaMinutes: 22, openLocal: '07:00', closeLocal: '23:30' },
      cityConfig: null,
      serviceable: null,
    });
    expect(s.etaMinutes).toBe(22);
    expect(s.etaLabel).toBe('22 min');
  });

  // fee fields come from cityConfig only; null when absent
  it('fee fields null when cityConfig absent', () => {
    const s = restaurantStatus({
      deliveryInfo: { openNow: true, etaMinutes: 15, openLocal: '07:00', closeLocal: '23:30' },
      cityConfig: null,
      serviceable: null,
    });
    expect(s.deliveryFeePaisa).toBeNull();
    expect(s.freeAbovePaisa).toBeNull();
    expect(s.feeLabel).toBeNull();
    expect(s.freeAboveLabel).toBeNull();
  });

  // fee fields populated from cityConfig
  it('fee fields populated from cityConfig', () => {
    const s = restaurantStatus({
      deliveryInfo: null,
      cityConfig: { deliveryFeePaisa: 2900, freeDeliveryAbovePaisa: 19900 },
      serviceable: null,
    });
    expect(s.deliveryFeePaisa).toBe(2900);
    expect(s.freeAbovePaisa).toBe(19900);
    expect(s.feeLabel).toBe('₹29.0 delivery');
    expect(s.freeAboveLabel).toBe('Free delivery above ₹199.0');
  });

  // city config fee takes precedence over delivery fee when both present
  it('city config fee takes precedence when both present', () => {
    const s = restaurantStatus({
      deliveryInfo: { openNow: true, etaMinutes: 10, openLocal: '07:00', closeLocal: '23:30' },
      cityConfig: { deliveryFeePaisa: 2900, freeDeliveryAbovePaisa: 19900 },
      serviceable: null,
    });
    expect(s.deliveryFeePaisa).toBe(2900);
    expect(s.feeLabel).toBe('₹29.0 delivery');
    expect(s.freeAboveLabel).toBe('Free delivery above ₹199.0');
  });

  // isOpen true when openNow=true
  it('isOpen true when openNow=true', () => {
    const s = restaurantStatus({
      deliveryInfo: { openNow: true, etaMinutes: 10, openLocal: '07:00', closeLocal: '23:30' },
      cityConfig: null,
      serviceable: null,
    });
    expect(s.isOpen).toBe(true);
  });

  // minOrderPaisa always 0 (backend has no per-store minimum)
  it('minOrderPaisa is 0', () => {
    const s = restaurantStatus({ deliveryInfo: null, cityConfig: null, serviceable: null });
    expect(s.minOrderPaisa).toBe(0);
  });
});