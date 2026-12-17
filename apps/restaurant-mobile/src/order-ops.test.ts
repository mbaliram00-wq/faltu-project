import { describe, expect, it } from 'vitest';
import {
  codOutstandingPaisa,
  orderBoardEmptyState,
  orderSlaMinutes,
  activeHandoverCode,
  restaurantHandoverFlagEnabled,
  handoverCodeDisplay,
  handoverEligible,
  imagePreviewUri,
  inLane,
  laneOf,
  orderSupportDraft,
  parsePrepMinutes,
  paymentSummary,
  prepDeadline,
  settlementLines,
} from './order-ops.js';

describe('laneOf', () => {
  it('maps each live state to one explicit lane', () => {
    expect(laneOf('PAYMENT_CONFIRMED')).toBe('new');
    expect(laneOf('STORE_ACCEPTED')).toBe('accepted');
    expect(laneOf('PICKING')).toBe('preparing');
    expect(laneOf('PACKING')).toBe('preparing');
    expect(laneOf('PACKED')).toBe('ready');
    expect(laneOf('ASSIGNED')).toBe('ready');
    expect(inLane('ASSIGNED', 'picked')).toBe(false);
    expect(inLane('ASSIGNED', 'ready')).toBe(true);
    expect(laneOf('PICKED_UP')).toBe('picked');
    expect(laneOf('IN_TRANSIT')).toBe('picked');
    expect(laneOf('REFUNDED')).toBe('cancelled');
    expect(laneOf('DELIVERED')).toBeNull();
  });

  it('inLane is exact', () => {
    expect(inLane('PICKING', 'preparing')).toBe(true);
    expect(inLane('PICKING', 'ready')).toBe(false);
  });
});

describe('paymentSummary', () => {
  it('never claims a PSP status for prepaid orders', () => {
    expect(paymentSummary({ paymentMethod: 'PREPAID' })).toEqual({
      label: 'Prepaid',
      detail: '',
      tone: 'info',
    });
  });

  it('shows COD due until cash is collected', () => {
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'PENDING', codDuePaisa: 45_000 })).toEqual({
      label: 'Cash on delivery',
      detail: '₹450',
      tone: 'warning',
    });
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'COLLECTED' }).label).toBe('Cash collected');
  });

  it('maps every server CodStatus without guessing', () => {
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'PAID' })).toEqual({
      label: 'Cash collected',
      detail: '',
      tone: 'success',
    });
    expect(
      paymentSummary({ paymentMethod: 'COD', codStatus: 'PARTIAL', codDuePaisa: 45_000, codCollectedPaisa: 15_000 }),
    ).toEqual({
      label: 'Cash partially collected',
      detail: '₹150 / ₹450',
      tone: 'warning',
    });
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'RECONCILIATION_REQUIRED' })).toEqual({
      label: 'COD needs reconciliation',
      detail: '',
      tone: 'error',
    });
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'FAILED' })).toEqual({
      label: 'COD collection failed',
      detail: '',
      tone: 'error',
    });
  });

  it('never assumes collected for an unknown or missing status', () => {
    expect(paymentSummary({ paymentMethod: 'COD', codStatus: 'SOME_NEW_STATUS', codDuePaisa: 45_000 })).toEqual({
      label: 'Cash on delivery',
      detail: '₹450',
      tone: 'warning',
    });
    expect(paymentSummary({ paymentMethod: 'COD' }).label).toBe('Cash on delivery');
  });

  it('defaults missing method to prepaid (server default)', () => {
    expect(paymentSummary({}).label).toBe('Prepaid');
  });
});

describe('codOutstandingPaisa', () => {
  it('subtracts collected from due, never negative', () => {
    expect(codOutstandingPaisa({ codDuePaisa: 45_000, codCollectedPaisa: 15_000 })).toBe(30_000);
    expect(codOutstandingPaisa({ codDuePaisa: 45_000, codCollectedPaisa: 45_000 })).toBe(0);
    expect(codOutstandingPaisa({ codDuePaisa: 45_000, codCollectedPaisa: 60_000 })).toBe(0);
    expect(codOutstandingPaisa({})).toBe(0);
  });
});

describe('prepDeadline', () => {
  const start = '2026-10-24T10:00:00.000Z';
  const at = (iso: string) => Date.parse(iso);

  it('empty until preparation starts', () => {
    expect(prepDeadline({}, at('2026-10-24T10:05:00.000Z')).kind).toBe('none');
    expect(prepDeadline({ prepStartedAt: start }, at('2026-10-24T10:05:00.000Z')).kind).toBe('none');
  });

  it('counts down and then over', () => {
    expect(prepDeadline({ prepStartedAt: start, prepMinutes: 15 }, at('2026-10-24T10:05:00.000Z'))).toEqual({
      kind: 'ok',
      label: 'Prep in 10m',
      minutes: 10,
    });
    expect(prepDeadline({ prepStartedAt: start, prepMinutes: 15 }, at('2026-10-24T10:18:00.000Z'))).toEqual({
      kind: 'over',
      label: 'Prep late 3m',
      minutes: 3,
    });
  });
});

describe('settlementLines', () => {
  it('exposes only the three amounts the API returns', () => {
    expect(settlementLines({ grossPaisa: 100_000, deductionsPaisa: 15_000, netPaisa: 85_000 })).toEqual([
      { label: 'Gross', paisa: 100_000 },
      { label: 'Deductions', paisa: -15_000 },
      { label: 'Net', paisa: 85_000 },
    ]);
  });

  it('normalizes junk to zero', () => {
    expect(settlementLines({ grossPaisa: 'x' }).map((r) => r.paisa)).toEqual([0, -0, 0]);
  });
});

describe('orderSupportDraft', () => {
  it('carries the order id and status into a support case', () => {
    const d = orderSupportDraft({ id: 'abcdef12-3456', status: 'CANCELLED', totalPaisa: 20_000 });
    expect(d.subject).toBe('Order abcdef12 — support');
    expect(d.message).toContain('abcdef12-3456');
    expect(d.message).toContain('CANCELLED');
    expect(d.message).toContain('₹200');
  });
});

describe('imagePreviewUri', () => {
  it('accepts http(s) and API-relative paths only', () => {
    expect(imagePreviewUri('https://cdn.example/p.jpg')).toBe('https://cdn.example/p.jpg');
    expect(imagePreviewUri('/images/abc')).toBe('/images/abc');
    expect(imagePreviewUri('javascript:alert(1)')).toBeNull();
    expect(imagePreviewUri('data:image/png;base64,x')).toBeNull();
    expect(imagePreviewUri('   ')).toBeNull();
  });
});

describe('parsePrepMinutes', () => {
  it('treats blank as no declaration', () => {
    expect(parsePrepMinutes('')).toEqual({ minutes: null, error: null });
  });

  it('accepts the server range and rejects the rest', () => {
    expect(parsePrepMinutes('15')).toEqual({ minutes: 15, error: null });
    expect(parsePrepMinutes('0').error).not.toBeNull();
    expect(parsePrepMinutes('181').error).not.toBeNull();
    expect(parsePrepMinutes('7.5').error).not.toBeNull();
  });
});

describe('handoverEligible', () => {
  it('only ASSIGNED orders may issue a code (server canTransition gate)', () => {
    expect(handoverEligible('ASSIGNED')).toBe(true);
    expect(handoverEligible('PACKED')).toBe(false);
    expect(handoverEligible('PICKED_UP')).toBe(false);
    expect(handoverEligible('CANCELLED')).toBe(false);
    expect(handoverEligible(null)).toBe(false);
  });
});

describe('handoverCodeDisplay', () => {
  it('trims and uppercases, never logs', () => {
    expect(handoverCodeDisplay('  ab12  ')).toBe('AB12');
    expect(handoverCodeDisplay(null)).toBe('');
  });
});

describe('order board empty state', () => {
  for (const board of ['unknown', 'confirmed', 'unavailable'] as const) {
    for (const refreshing of [false, true]) {
      for (const filtered of [false, true]) {
        it(`renders ${board} with refreshing=${refreshing}, filtered=${filtered}`, () => {
          const expected = board === 'confirmed'
            ? (filtered ? 'filtered' : 'empty')
            : (refreshing ? 'loading' : 'unavailable');
          expect(orderBoardEmptyState(board, refreshing, filtered)).toBe(expected);
        });
      }
    }
  }
});

describe('outlet-scoped order SLA', () => {
  it('uses only the matching loaded outlet SLA', () => {
    expect(orderSlaMinutes('a', 'a', { id: 'a', slaMinutes: 20 })).toBe(20);
    expect(orderSlaMinutes('b', 'a', { id: 'a', slaMinutes: 20 })).toBe(0);
    expect(orderSlaMinutes('b', 'b', { id: 'a', slaMinutes: 20 })).toBe(0);
    expect(orderSlaMinutes('a', 'a', null)).toBe(0);
    expect(orderSlaMinutes(null, 'a', { id: 'a', slaMinutes: 20 })).toBe(0);
    expect(orderSlaMinutes('', '', { id: '', slaMinutes: 20 })).toBe(0);
  });
  it('does not substitute delivery ETA or invalid SLA values', () => {
    const etaOnly = { id: 'a', etaMinutes: 35 };
    expect(orderSlaMinutes('a', 'a', etaOnly)).toBe(0);
    for (const slaMinutes of [undefined, null, 0, -1, NaN, Infinity]) {
      expect(orderSlaMinutes('a', 'a', { id: 'a', slaMinutes })).toBe(0);
    }
  });
});

describe('restaurant pickup code display guard', () => {
  const now = Date.parse('2026-11-28T00:00:00.000Z');
  const code = { code: 'AB12CD', expiresAt: '2026-11-28T00:10:00.000Z' };
  it('only displays a valid code before its server expiry', () => {
    expect(activeHandoverCode(code, now)).toBe(true);
    expect(activeHandoverCode(code, now + 600_000)).toBe(false);
    expect(activeHandoverCode(code, now + 600_001)).toBe(false);
    expect(activeHandoverCode(undefined, now)).toBe(false);
  });
  it('rejects invalid code or expiry values', () => {
    expect(activeHandoverCode({ ...code, code: 'AB12' }, now)).toBe(false);
    expect(activeHandoverCode({ ...code, expiresAt: 'invalid' }, now)).toBe(false);
  });
});

describe('restaurant pickup handover rollout guard', () => {
  it('allows only confirmed unconditional activation', () => {
    expect(restaurantHandoverFlagEnabled({ enabled: true, rolloutPercentage: 100 })).toBe(true);
    expect(restaurantHandoverFlagEnabled({ enabled: true, userIds: [] })).toBe(true);
  });
  it.each([
    null,
    {},
    { enabled: false },
    { enabled: true, killSwitch: true },
    { enabled: true, rolloutPercentage: 50 },
    { enabled: true, userIds: ['some-user'] },
    { enabled: true, cohorts: ['some-cohort'] },
    { enabled: true, devices: ['android'] },
    { enabled: true, geoAreas: [{}] },
    { enabled: true, afterDate: '2026-11-28T00:00:00.000Z' },
    { enabled: true, userIds: 'invalid' },
  ])('fails closed for unconfirmed or context-dependent activation: %j', (flag) => {
    expect(restaurantHandoverFlagEnabled(flag)).toBe(false);
  });
});

describe('order board empty state', () => {
  it('renders confirmed empty and filtered boards despite pending ancillary work', () => {
    expect(orderBoardEmptyState('confirmed', true, false)).toBe('empty');
    expect(orderBoardEmptyState('confirmed', true, true)).toBe('filtered');
  });
  it('never reports an unconfirmed board as empty or filtered', () => {
    for (const board of ['unknown', 'unavailable'] as const) {
      expect(orderBoardEmptyState(board, true, false)).toBe('loading');
      expect(orderBoardEmptyState(board, false, true)).toBe('unavailable');
    }
  });
});
