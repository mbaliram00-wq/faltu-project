import { describe, expect, it } from 'vitest';
import {
  toPhoneE164,
  bucketOf,
  canCancel,
  canReject,
  ctaTimer,
  customerOrderCounts,
  delayTag,
  intakeAction,
  isLargeOrder,
  isReturningCustomer,
  parsePaisaInput,
  pickPriority,
  primaryCta,
  REJECT_REASONS,
  restockIds,
  riderStatusLabel,
  storeStatusLabel,
  ticketLines,
} from './labels.js';

describe('bucketOf', () => {
  it('maps real order states to display buckets', () => {
    expect(bucketOf('PAYMENT_CONFIRMED')).toBe('NEW');
    expect(bucketOf('STORE_ACCEPTED')).toBe('ACCEPTED');
    expect(bucketOf('PICKING')).toBe('PREPARING');
    expect(bucketOf('PACKING')).toBe('PREPARING');
    expect(bucketOf('PACKED')).toBe('READY');
    expect(bucketOf('ASSIGNED')).toBe('HANDED_OFF');
    expect(bucketOf('PICKED_UP')).toBe('HANDED_OFF');
    expect(bucketOf('IN_TRANSIT')).toBe('HANDED_OFF');
    expect(bucketOf('DELIVERED')).toBe('COMPLETED');
    expect(bucketOf('CANCELLED')).toBe('CANCELLED');
    expect(bucketOf('UNKNOWN_X')).toBe('HANDED_OFF');
  });
});

describe('primaryCta', () => {
  it('Accept for NEW', () => {
    expect(primaryCta('PAYMENT_CONFIRMED')).toEqual({ label: 'Accept', to: 'STORE_ACCEPTED' });
  });
  it('Start preparing for ACCEPTED', () => {
    expect(primaryCta('STORE_ACCEPTED')).toEqual({ label: 'Start preparing', to: 'PICKING' });
  });
  it('Mark ready for PREPARING (PICKING and PACKING)', () => {
    expect(primaryCta('PICKING')).toEqual({ label: 'Mark ready', to: 'PACKED' });
    expect(primaryCta('PACKING')).toEqual({ label: 'Mark ready', to: 'PACKED' });
  });
  it('no CTA for READY or later', () => {
    expect(primaryCta('PACKED')).toBeNull();
    expect(primaryCta('ASSIGNED')).toBeNull();
    expect(primaryCta('DELIVERED')).toBeNull();
    expect(primaryCta('CANCELLED')).toBeNull();
  });
  it('never suggests DELIVERED — partner cannot deliver', () => {
    for (const s of ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']) {
      expect(primaryCta(s)?.to).not.toBe('DELIVERED');
    }
  });
});

describe('canCancel', () => {
  it('true while machine can still reach CANCELLED', () => {
    expect(canCancel('PAYMENT_CONFIRMED')).toBe(true);
    expect(canCancel('STORE_ACCEPTED')).toBe(true);
    expect(canCancel('PICKING')).toBe(true);
  });
  it('false for READY and later', () => {
    expect(canCancel('PACKED')).toBe(false);
    expect(canCancel('DELIVERED')).toBe(false);
    expect(canCancel('CANCELLED')).toBe(false);
  });
});

describe('storeStatusLabel', () => {
  it('maps intake modes', () => {
    expect(storeStatusLabel('OPEN', false)).toBe('Open');
    expect(storeStatusLabel('PAUSED', true)).toBe('Paused');
    expect(storeStatusLabel('CLOSED', true)).toBe('Closed');
    expect(storeStatusLabel('BUSY', true)).toBe('Busy');
    expect(storeStatusLabel('SCHEDULED', true)).toBe('Scheduled');
  });
  it('falls back to isOpen', () => {
    expect(storeStatusLabel(undefined, false)).toBe('Closed');
    expect(storeStatusLabel(undefined, true)).toBe('Open');
  });
});

describe('intakeAction', () => {
  it('OPEN/BUSY → Pause', () => {
    expect(intakeAction('OPEN')).toEqual({ to: 'PAUSED', label: 'Pause' });
    expect(intakeAction('BUSY')).toEqual({ to: 'PAUSED', label: 'Pause' });
  });
  it('PAUSED/CLOSED → Resume', () => {
    expect(intakeAction('PAUSED')).toEqual({ to: 'OPEN', label: 'Resume' });
    expect(intakeAction('CLOSED')).toEqual({ to: 'OPEN', label: 'Resume' });
  });
});

describe('delayTag', () => {
  const NOW = Date.parse('2026-01-10T12:00:00Z');
  it('no SLA → no chip even when old', () => {
    const old = new Date(NOW - 60 * 60 * 1000).toISOString();
    expect(delayTag(old, 0, NOW)).toEqual({ kind: 'none', label: '' });
    expect(delayTag(old, null, NOW)).toEqual({ kind: 'none', label: '' });
    expect(delayTag(old, undefined, NOW)).toEqual({ kind: 'none', label: '' });
  });
  it('age under half SLA → none', () => {
    const t = new Date(NOW - 3 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW).kind).toBe('none');
  });
  it('age past half SLA → aging', () => {
    const t = new Date(NOW - 12 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW)).toEqual({ kind: 'aging', label: 'Aging 12m' });
  });
  it('age past SLA → over', () => {
    const t = new Date(NOW - 25 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW)).toEqual({ kind: 'over', label: 'SLA +5m' });
  });
  it('age ≥ 1 day → Nd late', () => {
    const t = new Date(NOW - 25 * 60 * 60 * 1000).toISOString();
    expect(delayTag(t, 20, NOW)).toEqual({ kind: 'over', label: '1d late' });
  });
  it('missing createdAt → none', () => {
    expect(delayTag(undefined, 20, NOW).kind).toBe('none');
    expect(delayTag(null, 20, NOW).kind).toBe('none');
    expect(delayTag('not-a-date', 20, NOW).kind).toBe('none');
  });
});

describe('pickPriority', () => {
  const A = { status: 'PAYMENT_CONFIRMED', createdAt: '2026-01-10T10:00:00Z' };
  const B = { status: 'PAYMENT_CONFIRMED', createdAt: '2026-01-10T09:00:00Z' };
  const C = { status: 'STORE_ACCEPTED', createdAt: '2026-01-10T08:00:00Z' };
  it('picks oldest NEW over ACCEPTED', () => {
    expect(pickPriority([A, B, C])).toBe(B);
  });
  it('NEW always outranks ACCEPTED regardless of age', () => {
    expect(pickPriority([A, C])).toBe(A);
  });
  it('falls back to oldest ACCEPTED when no NEW', () => {
    expect(pickPriority([{ status: 'STORE_ACCEPTED', createdAt: '2026-01-10T09:30:00Z' }, C])).toBe(C);
    expect(pickPriority([C])).toBe(C);
  });
  it('null when nothing actionable', () => {
    expect(pickPriority([{ status: 'PACKED' }])).toBeNull();
    expect(pickPriority([])).toBeNull();
  });
});

describe('parsePaisaInput', () => {
  it('accepts integer ≥ 1', () => {
    expect(parsePaisaInput('1')).toBe(1);
    expect(parsePaisaInput(' 1990 ')).toBe(1990);
  });
  it('rejects float, zero, negative, empty, garbage', () => {
    expect(parsePaisaInput('19.5')).toBeNull();
    expect(parsePaisaInput('0')).toBeNull();
    expect(parsePaisaInput('-100')).toBeNull();
    expect(parsePaisaInput('')).toBeNull();
    expect(parsePaisaInput('abc')).toBeNull();
  });
});

describe('ctaTimer', () => {
  const now = Date.parse('2026-10-16T12:00:00.000Z');
  it('counts down to the SLA deadline from createdAt', () => {
    expect(ctaTimer({ createdAt: '2026-10-16T11:57:30.000Z' }, 5, now)).toBe('2:30');
  });
  it('shows +past target when over', () => {
    expect(ctaTimer({ createdAt: '2026-10-16T11:50:00.000Z' }, 5, now)).toBe('+5:00');
  });
  it('collapses multi-day lateness to days, not four-digit minutes', () => {
    expect(ctaTimer({ createdAt: '2026-10-12T12:00:00.000Z' }, 5, now)).toBe('3d late');
  });
  it('prefers the declared prep target once prep has started', () => {
    expect(
      ctaTimer(
        { createdAt: '2026-10-16T11:30:00.000Z', prepStartedAt: '2026-10-16T11:58:00.000Z', prepMinutes: 5 },
        60,
        now,
      ),
    ).toBe('3:00');
  });
  it('empty without any timer source', () => {
    expect(ctaTimer({}, 0, now)).toBe('');
    expect(ctaTimer({ createdAt: 'not-a-date' }, 5, now)).toBe('');
    expect(ctaTimer({ createdAt: '2026-10-16T11:57:30.000Z' }, 0, now)).toBe('');
  });
});

describe('large order', () => {
  it('5+ plates is a large order', () => {
    expect(isLargeOrder({ items: [{ quantity: 4 }, { quantity: 1 }] })).toBe(true);
    expect(isLargeOrder({ items: [{ quantity: 3 }, { quantity: 1 }] })).toBe(false);
  });
  it('missing quantities count as one plate each', () => {
    expect(isLargeOrder({ items: [{}, {}, {}, {}, {}] })).toBe(true);
    expect(isLargeOrder({ items: null })).toBe(false);
  });
});

describe('rider status line', () => {
  it('speaks only for rider-stage states', () => {
    expect(riderStatusLabel('PACKED')).toBe('Waiting for rider');
    expect(riderStatusLabel('ASSIGNED')).toBe('Rider assigned');
    expect(riderStatusLabel('PICKED_UP')).toBe('Rider picked up');
    expect(riderStatusLabel('IN_TRANSIT')).toBe('On the way');
  });
  it('kitchen states carry no rider claim', () => {
    expect(riderStatusLabel('PAYMENT_CONFIRMED')).toBeNull();
    expect(riderStatusLabel('STORE_ACCEPTED')).toBeNull();
    expect(riderStatusLabel('PICKING')).toBeNull();
  });
});

describe('returning customer', () => {
  it('counts loaded history per buyer and flags repeats only', () => {
    const counts = customerOrderCounts([
      { buyerId: 'u1' },
      { buyerId: 'u1' },
      { buyerId: 'u2' },
      { buyerId: null },
      {},
    ]);
    expect(isReturningCustomer(counts, 'u1')).toBe(true);
    expect(isReturningCustomer(counts, 'u2')).toBe(false);
    expect(isReturningCustomer(counts, 'missing')).toBe(false);
    expect(isReturningCustomer(counts, undefined)).toBe(false);
  });
});

describe('ticket lines', () => {
  it('renders qty × name with display-ready modifiers and the veg marker', () => {
    expect(
      ticketLines({
        items: [
          {
            productId: 'p1',
            name: 'Paneer Tikka',
            quantity: 2,
            veg: true,
            customizations: [{ name: 'Spice', value: 'Mild' }, { name: 'EXTRA' }, { value: 'No onion' }],
          },
        ],
      }),
    ).toEqual([{ qty: 2, name: 'Paneer Tikka', productId: 'p1', veg: true, mods: ['Spice: Mild', 'EXTRA', 'No onion'] }]);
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

describe('merchant refuse', () => {
  it('refusal is offered only before the kitchen starts moving', () => {
    expect(canReject('PAYMENT_CONFIRMED')).toBe(true);
    expect(canReject('STORE_ACCEPTED')).toBe(true);
    expect(canReject('PICKING')).toBe(false);
    expect(canReject('PACKED')).toBe(false);
    expect(canReject('DELIVERED')).toBe(false);
  });

  it('only "item unavailable" needs the 86 item list', () => {
    expect(REJECT_REASONS.map((r) => [r.code, r.needsItems])).toEqual([
      ['IOOS', true],
      ['KITCHEN_CLOSED', false],
      ['TOO_BUSY', false],
      ['OTHER', false],
    ]);
  });
});

describe('restock plan', () => {
  it('lists 86\'d dish ids in menu order', () => {
    expect(
      restockIds([
        { id: 'a', listed: true },
        { id: 'b', listed: false },
        { id: 7, listed: false },
        { id: 'c' },
      ]),
    ).toEqual(['b', '7']);
  });

  it('empty when nothing is 86\'d', () => {
    expect(restockIds([])).toEqual([]);
    expect(restockIds([{ id: 'a', listed: true }])).toEqual([]);
  });
});

// P2 parity port: bill breakdown (mirror of web labels tests).
import { billRows } from './labels';

describe('billRows (mobile port)', () => {
  it('itemizes line charges (add-ons folded into unit price) + fees, grand total last', () => {
    expect(
      billRows({
        totalPaisa: 80_00,
        deliveryFeePaisa: 30_00,
        discountPaisa: 10_00,
        items: [
          { quantity: 2, unitPricePaisa: 22_50 },
          { quantity: 1, unitPricePaisa: 15_00 },
        ],
      }),
    ).toEqual([
      { label: 'Items', paisa: 60_00 },
      { label: 'Delivery fee', paisa: 30_00 },
      { label: 'Discount', paisa: -10_00 },
      { label: 'Order Total', paisa: 80_00 },
    ]);
  });

  it('skips zero rows and falls back to qty 1', () => {
    expect(billRows({ totalPaisa: 250, items: [{ unitPricePaisa: 250 }] })).toEqual([
      { label: 'Items', paisa: 250 },
      { label: 'Order Total', paisa: 250 },
    ]);
  });
});

describe('ticketLines priced add-ons (mobile port)', () => {
  it('suffixes unpriced-value customizations with +₹, keeps modifier pairs plain', () => {
    expect(
      ticketLines({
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
      })[0].mods,
    ).toEqual(['Extra cheese +₹2.50', 'Spice: Medium']);
  });
});

describe('toPhoneE164 (Swiggy-style OTP login)', () => {
  it('adds +91 to 10-digit numbers, passes E.164 through, rejects junk', () => {
    expect(toPhoneE164(' 98765 43210 ')).toBe('+919876543210');
    expect(toPhoneE164('+918888888888')).toBe('+918888888888');
    expect(toPhoneE164('abcdefghijk')).toBeNull();
  });
});
