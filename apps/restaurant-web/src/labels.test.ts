// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { bucketOf, primaryCta, canCancel, storeStatusLabel, intakeAction, ticketLines } from './labels.js';

describe('restaurant partner bucket', () => {
  it('maps the four live prep states', () => {
    expect(bucketOf('PAYMENT_CONFIRMED')).toBe('NEW');
    expect(bucketOf('STORE_ACCEPTED')).toBe('ACCEPTED');
    expect(bucketOf('PICKING')).toBe('PREPARING');
    expect(bucketOf('PACKED')).toBe('READY');
  });

  it('terminal and rider-owned states carry no bucket action', () => {
    expect(bucketOf('IN_TRANSIT')).toBe('HANDED_OFF');
    expect(bucketOf('DELIVERED')).toBe('COMPLETED');
  });
});

describe('primaryCta', () => {
  it('Accept fires on a paid order', () => {
    expect(primaryCta('PAYMENT_CONFIRMED')).toEqual({ label: 'Accept', to: 'STORE_ACCEPTED' });
  });

  it('Start preparing fires on an accepted order', () => {
    expect(primaryCta('STORE_ACCEPTED')).toEqual({ label: 'Start preparing', to: 'PICKING' });
  });

  it('Mark ready fires while preparing', () => {
    expect(primaryCta('PICKING')).toEqual({ label: 'Mark ready', to: 'PACKED' });
  });

  it('READY and handoff states have no action', () => {
    expect(primaryCta('PACKED')).toBeNull();
    expect(primaryCta('IN_TRANSIT')).toBeNull();
  });
});

describe('cancel window', () => {
  it('allowed only before the rider owns the order', () => {
    // PACKED reaches CANCELLED in the state machine, but the partner board has
    // already handed the order to the handoff shelf by then — the restaurant
    // bucket scope is NEW/ACCEPTED/PREPARING (same as restaurant-mobile).
    expect(canCancel('PICKING')).toBe(true);
    expect(canCancel('PACKED')).toBe(false);
    expect(canCancel('IN_TRANSIT')).toBe(false);
  });
});

describe('intake control', () => {
  it('labels every operator mode', () => {
    expect(storeStatusLabel('OPEN', true)).toBe('Open');
    expect(storeStatusLabel('PAUSED', true)).toBe('Paused');
    expect(storeStatusLabel('BUSY', true)).toBe('Busy');
    expect(storeStatusLabel('SCHEDULED', true)).toBe('Scheduled');
    expect(storeStatusLabel(null, false)).toBe('Closed');
  });

  it('pauses an open store and resumes a paused one', () => {
    expect(intakeAction('OPEN')).toEqual({ to: 'PAUSED', label: 'Pause' });
    expect(intakeAction('PAUSED')).toEqual({ to: 'OPEN', label: 'Resume' });
  });
});

describe('kitchen ticket lines', () => {
  it('renders qty × name with display-ready modifiers and the veg marker', () => {
    expect(
      ticketLines({
        items: [
          {
            productId: 'p1',
            name: 'Paneer Tikka',
            quantity: 2,
            veg: true,
            customizations: [
              { name: 'Spice', value: 'Mild' },
              { name: 'EXTRA' },
              { value: 'No onion' },
            ],
          },
        ],
      }),
    ).toEqual([
      {
        qty: 2,
        name: 'Paneer Tikka',
        productId: 'p1',
        veg: true,
        mods: ['Spice: Mild', 'EXTRA', 'No onion'],
      },
    ]);
  });

  it('defaults a missing quantity to 1 and leaves unknown veg unmarked', () => {
    expect(ticketLines({ items: [{ productId: 7 }] })).toEqual([
      { qty: 1, name: null, productId: '7', veg: null, mods: [] },
    ]);
  });

  it('null/absent items yield no lines', () => {
    expect(ticketLines({})).toEqual([]);
    expect(ticketLines({ items: null })).toEqual([]);
  });
});

// P2 parity additions: bill breakdown, ₹ formatting, customer ordinal.
import { billRows, customerOrdinal } from './labels.js';

describe('billRows', () => {
  it('itemizes items + add-ons + optional fees and lands on the grand total', () => {
    const rows = billRows({
      totalPaisa: 45_00,
      deliveryFeePaisa: 30_00,
      tipPaisa: 20_00,
      discountPaisa: 10_00,
      items: [
        { quantity: 2, unitPricePaisa: 10_00, customizations: [{ pricePaisa: 5_00 }, {}] },
        { quantity: 1, unitPricePaisa: 10_00 },
      ],
    });
    expect(rows).toEqual([
      { label: 'Items', paisa: 30_00 },
      { label: 'Add-ons', paisa: 5_00 },
      { label: 'Delivery fee', paisa: 30_00 },
      { label: 'Tip', paisa: 20_00 },
      { label: 'Discount', paisa: -10_00 },
      { label: 'Order Total', paisa: 45_00 },
    ]);
  });

  it('falls back to qty 1 and skips zero surcharge rows', () => {
    expect(billRows({ totalPaisa: 250, items: [{ unitPricePaisa: 250 }] })).toEqual([
      { label: 'Items', paisa: 250 },
      { label: 'Order Total', paisa: 250 },
    ]);
  });
});

it('labels the first sight as new and later ones as ordinals', () => {
  expect(customerOrdinal(1)).toBe('New customer');
  expect(customerOrdinal(3)).toBe('Order #3');
});
