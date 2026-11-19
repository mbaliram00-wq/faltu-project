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

  it('uses the active locale for live order status copy', () => {
    const hindi = (key: string) => ({
      'liveOrderStrip.runningLate': 'डिलीवरी में देर हो रही है',
      'status.PICKED_UP': 'डिलीवरी के लिए निकल गया',
      'liveOrderStrip.arrivingStatus': 'पहुँच रहा है · {status}',
    }[key] ?? key);
    expect(liveOrderStripLabel({ status: 'PICKED_UP', countdown: null, overdue: true }, hindi))
      .toBe('डिलीवरी में देर हो रही है');
    expect(liveOrderStripLabel({ status: 'PICKED_UP', countdown: null, overdue: false }, hindi))
      .toBe('पहुँच रहा है · डिलीवरी के लिए निकल गया');
  });

  it('no clock yet → status line', () => {
    expect(
      liveOrderStripLabel({ status: 'PICKED_UP', countdown: null, overdue: false }),
    ).toBe('Arriving · Picked up');
  });
});
