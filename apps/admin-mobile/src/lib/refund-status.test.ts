import { describe, expect, it } from 'vitest';
import {
  claimInFlight,
  describeCancel,
  describeRefund,
  failureOutcome,
} from './refund-status';

const PSP = /psp|payment provider|submitted to the/i;
const FALSE_SUCCESS = /refund successful|refunded per policy|submitted to the psp/i;

describe('describeCancel', () => {
  it('states cancellation and a confirmed payment status separately', () => {
    const out = describeCancel({
      status: 'REFUNDED',
      refund: { paymentId: 'pay_12345678', paymentStatus: 'REFUNDED', amountPaisa: 15000 },
    });
    expect(out.outcome).toBe('success');
    expect(out.message).toContain('Order cancelled');
    expect(out.message).toContain('status REFUNDED');
    expect(out.message).toContain('₹150');
    expect(out.message).not.toMatch(PSP);
    expect(out.message).not.toMatch(FALSE_SUCCESS);
  });

  it('does not treat a pending refund as confirmed', () => {
    const out = describeCancel({
      status: 'CANCELLED',
      refund: { paymentId: 'pay_pend', paymentStatus: 'PENDING', amountPaisa: 500 },
    });
    expect(out.outcome).not.toBe('success');
    expect(out.message).toContain('Order cancelled');
    expect(out.message).toContain('PENDING');
    expect(out.message).toContain('not confirmed');
    expect(out.message).not.toMatch(FALSE_SUCCESS);
  });

  it('keeps a failed refund distinct from cancellation', () => {
    const out = describeCancel({
      status: 'CANCELLED',
      refund: { paymentId: 'pay_fail', paymentStatus: 'FAILED', amountPaisa: 500 },
    });
    expect(out.outcome).toBe('error');
    expect(out.message).toContain('Order cancelled');
    expect(out.message).toContain('FAILED');
    expect(out.message).toContain('did not succeed');
    expect(out.message).not.toMatch(FALSE_SUCCESS);
  });

  it('does not claim a provider submission when the response has no provider field', () => {
    const out = describeCancel({
      status: 'SETTLED',
      refund: { paymentId: 'pay_ledger', paymentStatus: 'REFUNDED', amountPaisa: 100 },
    });
    expect(out.message).toContain('status REFUNDED');
    expect(out.message).not.toMatch(PSP);
    expect(JSON.stringify(out)).not.toMatch(/razorpay|provider/i);
  });

  it('says refund is unconfirmed when the cancel response omits it', () => {
    const out = describeCancel({ status: 'CANCELLED', refund: null });
    expect(out.outcome).toBe('unknown');
    expect(out.message).toContain('Order cancelled');
    expect(out.message).toContain('not returned');
    expect(out.message).toContain('not confirmed');
    expect(out.message).not.toMatch(FALSE_SUCCESS);
  });

  it('uses the persisted ledger status when payment row is still confirmed', () => {
    const pending = describeCancel({
      status: 'CANCELLED',
      refund: { paymentId: 'pay_p', paymentStatus: 'CONFIRMED', amountPaisa: 500, ledgerStatus: 'PENDING' },
    });
    expect(pending.outcome).toBe('unknown');
    expect(pending.message).toContain('ledger status PENDING');

    const failed = describeCancel({
      status: 'CANCELLED',
      refund: { paymentId: 'pay_f', paymentStatus: 'CONFIRMED', amountPaisa: 500, ledgerStatus: 'FAILED' },
    });
    expect(failed.outcome).toBe('error');
    expect(failed.message).toContain('ledger status FAILED');
  });

  it('does not echo an unsafe status string', () => {
    const raw = 'REFUNDED<script>';
    const out = describeCancel({ status: 'CANCELLED', refund: { paymentStatus: raw, paymentId: raw } });
    expect(out.message).not.toContain(raw);
    expect(out.message).toContain('not returned');
  });

  it('does not confirm cancellation from a non-cancel status', () => {
    const out = describeCancel({ status: 'PACKED', refund: null });
    expect(out.outcome).not.toBe('success');
    expect(out.message).not.toContain('Order cancelled');
    expect(out.message).toContain('not confirmed');
  });

  it('returns copy only — no retry flag that would fire another refund', () => {
    const out = describeCancel({ status: 'CANCELLED', refund: null });
    expect(out).not.toHaveProperty('retry');
    expect(out).not.toHaveProperty('idempotencyKey');
  });
});

describe('describeRefund', () => {
  it('reports the payment row status and not a PSP submission', () => {
    const out = describeRefund({ id: 'pay_abcdef', status: 'REFUNDED', amountPaisa: 200 });
    expect(out.outcome).toBe('success');
    expect(out.message).toContain('status REFUNDED');
    expect(out.message).toContain('not a provider receipt');
    expect(out.message).not.toMatch(PSP);
  });

  it('does not confirm a pending or missing refund', () => {
    expect(describeRefund({ id: 'pay_1', status: 'PENDING' }).message).toContain('not confirmed');
    expect(describeRefund({}).message).toContain('not returned');
    expect(describeRefund({ status: 'FAILED' }).outcome).toBe('error');
  });

  it('drops a non-integer amount instead of showing a float', () => {
    const out = describeRefund({ id: 'pay_1', status: 'REFUNDED', amountPaisa: 10.5 });
    expect(out.message).not.toContain('10.5');
  });
});

describe('failureOutcome', () => {
  it('does not turn a cancel failure into a success message', () => {
    const out = failureOutcome(new Error('Cannot cancel from status PACKED'));
    expect(out.outcome).toBe('error');
    expect(out.message).toContain('Cannot cancel');
    expect(out.message).not.toMatch(FALSE_SUCCESS);
  });

  it('treats a timeout as unknown and does not send it again', () => {
    const out = failureOutcome(new Error('timeout of 10000ms exceeded'));
    expect(out.outcome).toBe('unknown');
    expect(out.message).toContain('not sent again');
    expect(out.message).not.toMatch(/refunded|psp/i);
  });

  it('strips control characters from a server message', () => {
    const out = failureOutcome(new Error('nope\u0000<script>'));
    expect(out.message).not.toContain('\u0000');
    expect(out.outcome).toBe('error');
  });
});

describe('claimInFlight', () => {
  it('rejects a second tap while the first request is still pending', () => {
    const flag = { current: false };
    expect(claimInFlight(flag)).toBe(true);
    expect(claimInFlight(flag)).toBe(false);
    flag.current = false;
    expect(claimInFlight(flag)).toBe(true);
  });
});
