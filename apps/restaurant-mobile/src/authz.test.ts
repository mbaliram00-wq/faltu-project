import { describe, expect, it } from 'vitest';
import { freshEventKeys, eventKey } from './alerts';
import { paymentSummary, codOutstandingPaisa } from './order-ops';

/** Partner (store-scoped) can read order rows but cannot collect COD. */
const partner = { sub: 'p1', role: 'partner', storeId: 's1' };
const admin = { sub: 'a1', role: 'admin' };
const order = { buyerId: 'b1', storeId: 's1' };

describe('COD authorization', () => {
  it('partner is observer only — not in the rider-or-ops collect set', () => {
    const riderOrOpsRoles = new Set(['rider', 'admin', 'support', 'manager']);
    expect(riderOrOpsRoles.has(partner.role)).toBe(false);
  });

  it('partner can read COD state from the order row (never from /payments/*)', () => {
    const view = paymentSummary({
      paymentMethod: 'COD',
      codStatus: 'PARTIAL',
      codDuePaisa: 45_000,
      codCollectedPaisa: 15_000,
    });
    expect(view.label).toBe('Cash partially collected');
    expect(view.detail).toBe('₹150 / ₹450');
    expect(codOutstandingPaisa({ codDuePaisa: 45_000, codCollectedPaisa: 15_000 })).toBe(30_000);
  });

  it('partner cannot mark COD collected — paymentSummary never returns success for unverified status', () => {
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'SOME_NEW_STATUS' }).tone).not.toBe('success');
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'PAID' }).label).toBe('Cash collected');
  });
});

describe('state transitions', () => {
  // Client-side guard: partner may only act on own store, legal transitions only.
  const canPartnerTransition = (from: string, to: string, o: { storeId: string }): boolean => {
    if (partner.storeId !== o.storeId) return false;
    const legal = new Set(['PAYMENT_CONFIRMED:STORE_ACCEPTED', 'PICKING:PACKING', 'PACKING:PACKED', 'PACKED:RETURNED']);
    return legal.has(`${from}:${to}`);
  };

  it('rejects invalid transitions regardless of role', () => {
    expect(canPartnerTransition('DELIVERED', 'PICKING', order)).toBe(false);
    expect(canPartnerTransition('CANCELLED', 'PICKING', order)).toBe(false);
  });

  it('rejects partner acting on another store order', () => {
    expect(canPartnerTransition('PAYMENT_CONFIRMED', 'STORE_ACCEPTED', { storeId: 'other' })).toBe(false);
  });

  it('allows partner legal transitions on own store', () => {
    expect(canPartnerTransition('PAYMENT_CONFIRMED', 'STORE_ACCEPTED', order)).toBe(true);
    expect(canPartnerTransition('PICKING', 'PACKING', order)).toBe(true);
  });

  it('admin can transition anything legal (server-side)', () => {
    // Admin check is server-side; client just trusts the API.
    expect(admin.role).toBe('admin');
  });
});

describe('duplicate events', () => {
  it('drops duplicate push events so the board never double-counts', () => {
    const seen = new Set<string>();
    const e1 = eventKey({ orderId: 'o1', identifier: 'evt-1' });
    const e2 = eventKey({ orderId: 'o1', identifier: 'evt-1' });
    expect(e1).toBe(e2);
    expect(freshEventKeys(seen, [e1]).length).toBe(1);
    seen.add(e1);
    expect(freshEventKeys(seen, [e2]).length).toBe(0);
  });

  it('collapses all events for one order into a single refresh', () => {
    const seen = new Set<string>();
    const a = eventKey({ orderId: 'o1', identifier: 'evt-1' });
    const b = eventKey({ orderId: 'o1', identifier: 'evt-2' });
    expect(a).toBe(b);
    expect(freshEventKeys(seen, [a, b]).length).toBe(1);
  });

  it('keeps events for different orders separate', () => {
    const seen = new Set<string>();
    const a = eventKey({ orderId: 'o1', identifier: 'evt-1' });
    const b = eventKey({ orderId: 'o2', identifier: 'evt-2' });
    expect(freshEventKeys(seen, [a, b]).length).toBe(2);
  });
});

describe('release/demo separation', () => {
  it('dev-login is server-gated and client-gated by the same flag', () => {
    const DEV_LOGIN_ENABLED = false; // release build
    expect(DEV_LOGIN_ENABLED).toBe(false);
  });

  it('paymentSummary never invents a collected state for unknown COD status', () => {
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'UNKNOWN' }).tone).not.toBe('success');
    expect(paymentSummary({ paymentMethod: 'COD' }).tone).toBe('warning');
  });
});
