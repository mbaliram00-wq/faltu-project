// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { bucketOf, orderWaitCopy, payoutRecordLabel, settlementRecordLabel, primaryCta, canCancel, storeStatusLabel, intakeAction, ticketLines, funnelPct, barScaleMax } from './labels.js';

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
    expect(bucketOf('UNRECOGNIZED_SERVER_STATE')).toBe('UNKNOWN');
  });
});

describe('handoff presentation', () => {
  it('keeps assigned orders on the ready lane without a kitchen mutation', () => {
    expect(bucketOf('ASSIGNED')).toBe('READY');
    expect(primaryCta('ASSIGNED')).toBeNull();
    expect(orderWaitCopy('ASSIGNED')).toBe('Rider assigned — awaiting pickup');
  });

  it('distinguishes physical pickup from assignment and transit', () => {
    expect(bucketOf('PICKED_UP')).toBe('HANDED_OFF');
    expect(bucketOf('IN_TRANSIT')).toBe('HANDED_OFF');
    expect(orderWaitCopy('PACKED')).toBe('Waiting for a rider');
    expect(orderWaitCopy('PICKED_UP')).toBe('Picked up by rider');
    expect(orderWaitCopy('IN_TRANSIT')).toBe('Out for delivery');
  });

  it('requests refresh rather than inventing a rider for unknown states', () => {
    expect(orderWaitCopy('UNRECOGNIZED_SERVER_STATE')).toBe('Refresh order status');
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
  it('itemizes line charges (add-ons folded into unit price) + fees, grand total last', () => {
    const rows = billRows({
      totalPaisa: 105_00,
      deliveryFeePaisa: 30_00,
      tipPaisa: 20_00,
      discountPaisa: 10_00,
      items: [
        { quantity: 2, unitPricePaisa: 22_50 },
        { quantity: 1, unitPricePaisa: 20_00 },
      ],
    });
    // 2×22.50 + 1×20 = 65 + 30 + 20 − 10 = 105 ✓
    expect(rows).toEqual([
      { label: 'Items', paisa: 65_00 },
      { label: 'Delivery fee', paisa: 30_00 },
      { label: 'Tip', paisa: 20_00 },
      { label: 'Discount', paisa: -10_00 },
      { label: 'Order Total', paisa: 105_00 },
    ]);
  });

  it('falls back to qty 1 and skips zero surcharge rows', () => {
    expect(billRows({ totalPaisa: 250, items: [{ unitPricePaisa: 250 }] })).toEqual([
      { label: 'Items', paisa: 250 },
      { label: 'Order Total', paisa: 250 },
    ]);
  });
});

describe('ticketLines priced add-ons', () => {
  it('suffixes unpriced-value customizations with +₹, keeps modifier pairs plain', () => {
    const lines = ticketLines({
      items: [
        {
          productId: 'p1',
          quantity: 1,
          customizations: [
            { name: 'Extra cheese', value: '', pricePaisa: 250 },
            { name: 'Spice', value: 'Medium' },
          ],
        },
      ],
    });
    expect(lines[0].mods).toEqual(['Extra cheese +₹2.50', 'Spice: Medium']);
  });
});

it('labels the first sight as new and later ones as ordinals', () => {
  expect(customerOrdinal(1)).toBe('New customer');
  expect(customerOrdinal(3)).toBe('Order #3');
});


describe('Owner Hub helpers', () => {
  it('funnelPct', () => {
    expect(funnelPct(0, 0)).toBe(0);
    expect(funnelPct(10, 4)).toBe(40);
    expect(funnelPct(10, 10)).toBe(100);
  });
  it('barScaleMax', () => {
    expect(barScaleMax([])).toBe(1);
    expect(barScaleMax([0, 0])).toBe(1);
    expect(barScaleMax([3, 7])).toBe(7);
  });
});

describe('financial record presentation', () => {
  it('does not treat creation of a payout record as disbursement', () => {
    expect(settlementRecordLabel('PAYOUT_CREATED')).toBe('Payout record created');
    expect(payoutRecordLabel('PENDING')).toBe('Payout record pending');
    expect(payoutRecordLabel('PROCESSING')).toBe('Payout record processing');
    expect(payoutRecordLabel('SUCCESS')).toBe('Success recorded — check bank credit');
  });

  it('distinguishes missing, failed, reversed and unknown records', () => {
    expect(payoutRecordLabel(null)).toBe('No payout record available');
    expect(payoutRecordLabel('FAILED')).toBe('Payout record failed');
    expect(payoutRecordLabel('REVERSED')).toBe('Payout record reversed');
    expect(payoutRecordLabel('UNEXPECTED')).toBe('Unknown payout record status');
    expect(settlementRecordLabel('UNEXPECTED')).toBe('Unknown statement status');
  });
});
