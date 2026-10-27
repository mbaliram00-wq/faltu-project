import { describe, expect, it } from 'vitest';
import { operationalFailureCounter } from './failure-counters.js';

describe('operational failure counters', () => {
  it('maps a PSP refund rejection', () => {
    const err = Object.assign(new Error('Razorpay refund failed'), {
      details: { code: 'REFUND_FAILED' },
    });
    expect(operationalFailureCounter(err)).toEqual({
      name: 'refund_failures_total',
      labels: { reason: 'psp_rejected' },
    });
  });

  it('maps a refund escalated to ops', () => {
    const err = Object.assign(new Error('stuck pending'), {
      details: { code: 'REFUND_ESCALATED' },
    });
    expect(operationalFailureCounter(err)).toEqual({
      name: 'refund_failures_total',
      labels: { reason: 'stuck_pending' },
    });
  });

  it('ignores errors without a details code', () => {
    expect(operationalFailureCounter(new Error('boom'))).toBeNull();
    expect(operationalFailureCounter({ details: { code: 42 } })).toBeNull();
    expect(operationalFailureCounter(null)).toBeNull();
  });

  it('ignores unrelated codes (no counter noise)', () => {
    const err = Object.assign(new Error('nope'), { details: { code: 'CANCEL_AFTER_PACK' } });
    expect(operationalFailureCounter(err)).toBeNull();
  });

  it('never copies free text or identifiers into the labels', () => {
    const err = Object.assign(new Error('customer 42 order abc'), {
      details: { code: 'REFUND_FAILED', orderId: 'abc', customerId: '42' },
    });
    const counter = operationalFailureCounter(err);
    expect(counter?.labels).toEqual({ reason: 'psp_rejected' });
    expect(JSON.stringify(counter)).not.toContain('42');
    expect(JSON.stringify(counter)).not.toContain('abc');
  });
});
