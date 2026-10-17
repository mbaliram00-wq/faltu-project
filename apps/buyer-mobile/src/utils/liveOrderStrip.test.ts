import { describe, it, expect } from 'vitest';
import { liveOrderStripLabel } from './liveOrderStrip';

describe('liveOrderStripLabel', () => {
  it('packing window wins over everything, in seconds', () => {
    expect(
      liveOrderStripLabel({
        status: 'PAYMENT_CONFIRMED',
        addItemsWindowMsRemaining: 119_000,
        countdown: '9:47',
        overdue: false,
      }),
    ).toBe('Forgot something? 119s');
  });

  it('overdue beats the clock (never shows 0:00)', () => {
    expect(
      liveOrderStripLabel({ status: 'PICKED_UP', countdown: null, overdue: true }),
    ).toBe('Running late');
  });

  it('live clock → Arriving in m:ss', () => {
    expect(
      liveOrderStripLabel({ status: 'PICKING', countdown: '9:47', overdue: false }),
    ).toBe('Arriving in 9:47');
  });

  it('unaccepted order keeps the honest waiting line', () => {
    expect(
      liveOrderStripLabel({ status: 'PAYMENT_CONFIRMED', countdown: null, overdue: false }),
    ).toBe('Confirmed · Waiting for store');
  });

  it('no clock yet → status line', () => {
    expect(
      liveOrderStripLabel({ status: 'PICKED_UP', countdown: null, overdue: false }),
    ).toBe('Arriving · Picked up');
  });
});
