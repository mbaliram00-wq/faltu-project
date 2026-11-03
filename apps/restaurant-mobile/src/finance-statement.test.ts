import { describe, expect, it } from 'vitest';
import type { PayoutSettlement } from '@faltu/api-client';
import { settlementOrderCount, settlementStatementHtml } from './finance-statement.js';

const NOW = new Date('2026-11-03T10:00:00.000Z');

const settlement = (overrides: Partial<PayoutSettlement> = {}): PayoutSettlement => ({
  id: 'settlement-1',
  payeeId: 'partner-1',
  payeeType: 'partner',
  week: '2026-W44',
  grossPaisa: 100_000,
  deductionsPaisa: 15_000,
  netPaisa: 85_000,
  status: 'PAYOUT_CREATED',
  orderCount: 2,
  orderIds: ['order-1', 'order-2'],
  payout: {
    id: 'payout-1',
    amountPaisa: 85_000,
    method: 'bank',
    status: 'SUCCESS',
    gatewayPayoutId: 'pout-123',
    createdAt: '2026-11-02T10:00:00.000Z',
    processedAt: '2026-11-03T09:00:00.000Z',
  },
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-03T09:00:00.000Z',
  ...overrides,
});

describe('settlementStatementHtml', () => {
  it('renders the exact settlement and payout facts supplied by the API', () => {
    const html = settlementStatementHtml([settlement()], {
      partnerName: 'Patna Kitchen',
      lang: 'en',
      generatedAt: NOW,
    });
    expect(html).toContain('Patna Kitchen');
    expect(html).toContain('2026-W44');
    expect(html).toContain('Food gross');
    expect(html).toContain('Platform fee');
    expect(html).toContain('Net payable');
    expect(html).toContain('2');
    expect(settlementOrderCount(settlement())).toBe('2');
    expect(settlementOrderCount(settlement({ orderCount: undefined }))).toBe('2');
    expect(settlementOrderCount(settlement({ orderCount: undefined, orderIds: undefined }))).toBe('—');
    expect(settlementOrderCount(settlement({ orderCount: null, orderIds: undefined }))).toBe('—');
    expect(settlementOrderCount(settlement({ orderCount: 2.5, orderIds: undefined }))).toBe('—');
    expect(html).toContain('Paid');
    expect(html).toContain('pout-123');
    expect(html).toContain('Not a tax invoice');
    expect(html).toContain('refund');
    expect(html).not.toContain('accountSnapshot');
    expect(html).not.toContain('failureReason');
  });

  it('escapes partner and payout reference content before inserting HTML', () => {
    const row = settlement({
      payout: {
        ...settlement().payout!,
        gatewayPayoutId: '<img src=x onerror=1>',
      },
    });
    const html = settlementStatementHtml([row], {
      partnerName: '<script>bad()</script> & Co',
      lang: 'en',
      generatedAt: NOW,
    });
    expect(html).not.toContain('<script>bad()');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt; &amp; Co');
    expect(html).toContain('&lt;img src=x onerror=1&gt;');
  });

  it('distinguishes a confirmed missing payout from an older response without payout data', () => {
    const noPayout = settlement({ payout: null });
    const legacy = settlement();
    delete legacy.payout;
    const noPayoutHtml = settlementStatementHtml([noPayout], { lang: 'en', generatedAt: NOW });
    const legacyHtml = settlementStatementHtml([legacy], { lang: 'en', generatedAt: NOW });
    expect(noPayoutHtml).toContain('No payout record yet');
    expect(legacyHtml).toContain('Payout details unavailable from this server version');
  });

  it('marks cached statements when refresh failed and localizes the note', () => {
    const html = settlementStatementHtml([settlement()], {
      lang: 'hi',
      generatedAt: NOW,
      stale: true,
    });
    expect(html).toContain('रीफ्रेश पूरा नहीं हुआ');
    expect(html).toContain('यह टैक्स इनवॉइस नहीं है');
  });
});
