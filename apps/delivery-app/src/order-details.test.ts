import { describe, expect, it } from 'vitest';
import { formatOrderForRider, orderStatusText, orderTotalDisplay } from './order-details.js';

describe('order details formatting', () => {
  it('applies safe display defaults when optional API fields are absent', () => {
    expect(formatOrderForRider({ id: 'o1', status: 'ASSIGNED' })).toEqual({
      id: 'o1',
      status: 'ASSIGNED',
      storeName: 'Store',
      storeAddress: '',
      customerName: 'Customer',
      customerAddress: '',
      items: [],
      totalPaisa: 0,
      deliveryFeePaisa: 0,
      tipPaisa: 0,
      distanceKm: 0,
      etaMinutes: 0,
    });
  });

  it('formats populated order and item data without changing paisa units', () => {
    expect(formatOrderForRider({
      id: 'o2',
      status: 'IN_TRANSIT',
      storeId: 's1',
      storeName: 'Local Store',
      storeAddress: 'Main Road',
      customerName: 'Buyer',
      customerAddress: 'Ward 4',
      items: [
        { name: 'Rice', quantity: 2, unitPricePaisa: 4_500 },
        { quantity: 1 },
      ],
      totalPaisa: 9_000,
      deliveryFeePaisa: 500,
      tipPaisa: 200,
      distanceKm: 3.5,
      etaMinutes: 12,
    })).toMatchObject({
      storeName: 'Local Store',
      storeAddress: 'Main Road',
      customerName: 'Buyer',
      customerAddress: 'Ward 4',
      items: [
        { name: 'Rice', quantity: 2, pricePaisa: 4_500 },
        { name: 'Item', quantity: 1, pricePaisa: 0 },
      ],
      totalPaisa: 9_000,
      deliveryFeePaisa: 500,
      tipPaisa: 200,
      distanceKm: 3.5,
      etaMinutes: 12,
    });
  });

  it('maps known statuses and preserves unknown backend statuses', () => {
    expect(orderStatusText('ASSIGNED')).toBe('Pickup ready');
    expect(orderStatusText('PICKED_UP')).toBe('Picked up');
    expect(orderStatusText('IN_TRANSIT')).toBe('On the way');
    expect(orderStatusText('DELIVERED')).toBe('Delivered');
    expect(orderStatusText('FAILED_DELIVERY')).toBe('Failed');
    expect(orderStatusText('RETURNED')).toBe('Returned');
    expect(orderStatusText('NEW_BACKEND_STATE')).toBe('NEW_BACKEND_STATE');
  });

  it('formats whole-rupee order totals', () => {
    expect(orderTotalDisplay(12_500)).toBe('₹125');
    expect(orderTotalDisplay(0)).toBe('₹0');
  });
});
