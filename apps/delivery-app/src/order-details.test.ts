import { describe, expect, it } from 'vitest';
import { formatOrderForRider, orderStatusText, orderTotalDisplay } from './order-details.js';

describe('formatOrderForRider', () => {
  const full = {
    id: 'ord_1',
    status: 'IN_TRANSIT',
    storeName: 'Spice Corner',
    storeAddress: 'Koramangala 5th Block',
    customerName: 'Riasing',
    customerAddress: 'Flat 302, Moon Residency',
    items: [
      { name: 'Butter Naan', quantity: 2, unitPricePaisa: 9_000 },
      { name: 'Paneer Roll', quantity: 1, unitPricePaisa: 15_500 },
    ],
    totalPaisa: 33_000,
    deliveryFeePaisa: 3_500,
    tipPaisa: 2_000,
    distanceKm: 4.2,
    etaMinutes: 18,
  };

  it('passes through real display fields and cents correctly', () => {
    const d = formatOrderForRider(full);
    expect(d.storeName).toBe('Spice Corner');
    expect(d.customerName).toBe('Riasing');
    expect(d.items).toEqual([
      { name: 'Butter Naan', quantity: 2, pricePaisa: 9_000 },
      { name: 'Paneer Roll', quantity: 1, pricePaisa: 15_500 },
    ]);
    expect(d.totalPaisa).toBe(33_000);
  });

  it('applies honest defaults for missing API fields', () => {
    const d = formatOrderForRider({
      id: 'ord_2',
      status: 'ASSIGNED',
      items: [{ quantity: 1 }],
    });
    expect(d.storeName).toBe('Store');
    expect(d.customerName).toBe('Customer');
    expect(d.items).toEqual([{ name: 'Item', quantity: 1, pricePaisa: 0 }]);
    expect(d.deliveryFeePaisa).toBe(0);
    expect(d.distanceKm).toBe(0);
  });
});

describe('orderStatusText', () => {
  it('uses rider-friendly copy for known statuses', () => {
    expect(orderStatusText('ASSIGNED')).toBe('Pickup ready');
    expect(orderStatusText('FAILED_DELIVERY')).toBe('Failed');
  });

  it('passes unknown statuses through (no fabricated copy)', () => {
    expect(orderStatusText('SOMETHING_NEW')).toBe('SOMETHING_NEW');
  });
});

describe('orderTotalDisplay', () => {
  it('renders rupees without trailing paise', () => {
    expect(orderTotalDisplay(33_000)).toBe('₹330');
    expect(orderTotalDisplay(0)).toBe('₹0');
  });
});
