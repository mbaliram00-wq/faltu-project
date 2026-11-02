import { describe, expect, it } from 'vitest';
import {
  classifyEarnings,
  countCompletedInWindow,
  orderValueLabel,
  reconciliationErrors,
  type HistoryRow,
  type SettlementSummary,
} from './earnings-trust.js';

const summary = (over: Partial<SettlementSummary> = {}): SettlementSummary => ({
  netPaisa: 0,
  grossPaisa: 0,
  deliveryCount: 0,
  pendingPayoutPaisa: 0,
  lastSettledAt: null,
  ...over,
});

const delivered = (id: string, at: string, totalPaisa = 25_000): HistoryRow => ({
  id,
  status: 'DELIVERED',
  totalPaisa,
  deliveredAt: at,
});

describe('classifyEarnings', () => {
  it('is UNAVAILABLE when the settlement service is down', () => {
    expect(classifyEarnings(null, [])).toEqual({ kind: 'UNAVAILABLE', reason: 'Earnings service unavailable' });
  });

  it('is NO_DATA with no settlement and no completed deliveries', () => {
    expect(classifyEarnings(summary(), [])).toEqual({ kind: 'NO_DATA' });
  });

  it('is PENDING_SETTLEMENT when deliveries exist but nothing settled (never shows ₹0 as earned)', () => {
    const history = [delivered('a', '2026-10-11T10:00:00Z'), delivered('b', '2026-10-11T12:00:00Z')];
    const trust = classifyEarnings(summary(), history);
    expect(trust.kind).toBe('PENDING_SETTLEMENT');
    if (trust.kind === 'PENDING_SETTLEMENT') expect(trust.unsettledCount).toBe(2);
  });

  it('is SETTLED when settlement covers all completed history', () => {
    const history = [delivered('a', '2026-10-11T10:00:00Z')];
    const s = summary({ netPaisa: 30_000, grossPaisa: 35_000, deliveryCount: 1, lastSettledAt: '2026-10-12T00:00:00Z' });
    expect(classifyEarnings(s, history).kind).toBe('SETTLED');
  });

  it('flags extra unsettled deliveries even after a settlement', () => {
    const history = [delivered('a', '2026-10-11T10:00:00Z'), delivered('b', '2026-10-12T10:00:00Z')];
    const s = summary({ netPaisa: 30_000, deliveryCount: 1, lastSettledAt: '2026-10-12T00:00:00Z' });
    const trust = classifyEarnings(s, history);
    expect(trust.kind).toBe('PENDING_SETTLEMENT');
    if (trust.kind === 'PENDING_SETTLEMENT') expect(trust.unsettledCount).toBe(1);
  });

  it('counts only DELIVERED, not failed/returned rows', () => {
    const history: HistoryRow[] = [
      { id: 'x', status: 'FAILED_DELIVERY', deliveredAt: '2026-10-11T10:00:00Z' },
      { id: 'y', status: 'RETURNED', deliveredAt: '2026-10-11T11:00:00Z' },
      delivered('z', '2026-10-11T12:00:00Z'),
    ];
    const trust = classifyEarnings(summary(), history);
    expect(trust.kind).toBe('PENDING_SETTLEMENT');
    if (trust.kind === 'PENDING_SETTLEMENT') expect(trust.unsettledCount).toBe(1);
  });
});

describe('countCompletedInWindow', () => {
  const now = Date.parse('2026-10-12T12:00:00Z');
  const DAY = 24 * 60 * 60 * 1000;

  it('counts deliveries inside the window', () => {
    const history = [
      delivered('today', '2026-10-12T09:00:00Z'),
      delivered('yesterday', '2026-10-11T09:00:00Z'),
      delivered('old', '2026-10-01T09:00:00Z'),
    ];
    expect(countCompletedInWindow(history, now, DAY)).toBe(1);
    expect(countCompletedInWindow(history, now, 7 * DAY)).toBe(2);
  });

  it('excludes non-delivered statuses', () => {
    const history: HistoryRow[] = [{ id: 'f', status: 'FAILED_DELIVERY', deliveredAt: '2026-10-12T09:00:00Z' }];
    expect(countCompletedInWindow(history, now, DAY)).toBe(0);
  });

  it('falls back to createdAt when deliveredAt is missing', () => {
    const history: HistoryRow[] = [{ id: 'n', status: 'DELIVERED', createdAt: '2026-10-12T09:00:00Z' }];
    expect(countCompletedInWindow(history, now, DAY)).toBe(1);
  });

  it('ignores unparsable dates', () => {
    const history: HistoryRow[] = [{ id: 'b', status: 'DELIVERED', deliveredAt: 'garbage' }];
    expect(countCompletedInWindow(history, now, DAY)).toBe(0);
  });
});

describe('reconciliationErrors', () => {
  it('passes for consistent inputs', () => {
    const s = summary({ netPaisa: 30_000, grossPaisa: 35_000, deliveryCount: 1 });
    expect(reconciliationErrors(s, [delivered('a', '2026-10-11T10:00:00Z')])).toEqual([]);
  });

  it('flags settlement count exceeding completed history', () => {
    const s = summary({ deliveryCount: 5 });
    const errs = reconciliationErrors(s, [delivered('a', '2026-10-11T10:00:00Z')]);
    expect(errs.some((e) => e.includes('exceeds'))).toBe(true);
  });

  it('flags negative money', () => {
    expect(reconciliationErrors(summary({ netPaisa: -1 }), [])).toContain('negative net payout');
    expect(reconciliationErrors(summary({ pendingPayoutPaisa: -5 }), [])).toContain('negative pending payout');
  });

  it('flags net above gross', () => {
    const errs = reconciliationErrors(summary({ netPaisa: 40_000, grossPaisa: 30_000, deliveryCount: 1 }), [
      delivered('a', '2026-10-11T10:00:00Z'),
    ]);
    expect(errs).toContain('net exceeds gross');
  });

  it('returns empty for a missing summary', () => {
    expect(reconciliationErrors(null, [])).toEqual([]);
  });
});

describe('orderValueLabel', () => {
  it('never exposes the order value as rider pay — positive values included', () => {
    // Deliberate: the order total is the CUSTOMER's value, not earnings. It must
    // never render as money on the earnings screen even when present.
    expect(orderValueLabel({ totalPaisa: 25_000 })).toBeNull();
  });

  it('returns null for absent or non-positive order values', () => {
    expect(orderValueLabel({})).toBeNull();
    expect(orderValueLabel({ totalPaisa: 0 })).toBeNull();
    expect(orderValueLabel({ totalPaisa: -5 })).toBeNull();
  });
});
