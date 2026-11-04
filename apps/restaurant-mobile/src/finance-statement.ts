import type { PayoutSettlement } from '@faltu/api-client';
import type { Lang, MessageKey } from './i18n.js';

type StatementOptions = {
  partnerName?: string | null;
  lang: Lang;
  generatedAt?: Date;
  stale?: boolean;
};

const COPY = {
  en: {
    title: 'Faltu partner statement',
    unknownStatus: 'Status unavailable',
    partner: 'Partner',
    generated: 'Generated',
    stale: 'Refresh did not complete. This PDF uses the last statement snapshot available on this device.',
    gross: 'Food gross',
    fee: 'Platform fee',
    net: 'Net payable',
    orders: 'Orders included',
    settlement: 'Settlement status',
    payout: 'Payout',
    payoutAmount: 'Payout amount',
    method: 'Method',
    reference: 'Provider reference',
    recorded: 'Recorded',
    processed: 'Processed',
    noPayout: 'No payout record yet',
    unknownPayout: 'Payout details unavailable from this server version',
    noRows: 'No settlement rows are available.',
    note: 'Food gross excludes delivery fees. The platform fee is the deduction shown in the settlement.',
    limitation: 'Not a tax invoice. The current API does not provide separate GST, TDS, refund or other adjustment lines. No such amounts are inferred in this statement.',
    paid: 'Paid',
    pending: 'Pending',
    processing: 'Processing',
    failed: 'Failed',
    reversed: 'Reversed',
    calculating: 'Calculating',
    ready: 'Ready',
    payoutCreated: 'Payout created',
  },
  hi: {
    title: 'फाल्टू पार्टनर स्टेटमेंट',
    unknownStatus: 'स्थिति उपलब्ध नहीं',
    partner: 'पार्टनर',
    generated: 'बनाया गया',
    stale: 'रीफ्रेश पूरा नहीं हुआ। इस PDF में डिवाइस पर उपलब्ध पिछला स्टेटमेंट डेटा है।',
    gross: 'फूड ग्रॉस',
    fee: 'प्लेटफ़ॉर्म फीस',
    net: 'देय नेट राशि',
    orders: 'शामिल ऑर्डर',
    settlement: 'सेटलमेंट स्थिति',
    payout: 'भुगतान',
    payoutAmount: 'भुगतान राशि',
    method: 'माध्यम',
    reference: 'पेमेंट प्रदाता संदर्भ',
    recorded: 'रिकॉर्ड हुआ',
    processed: 'प्रोसेस हुआ',
    noPayout: 'अभी भुगतान रिकॉर्ड नहीं है',
    unknownPayout: 'इस सर्वर संस्करण से भुगतान विवरण उपलब्ध नहीं है',
    noRows: 'कोई सेटलमेंट रिकॉर्ड उपलब्ध नहीं है।',
    note: 'फूड ग्रॉस में डिलीवरी शुल्क शामिल नहीं है। सेटलमेंट में दिखाई गई कटौती प्लेटफ़ॉर्म फीस है।',
    limitation: 'यह टैक्स इनवॉइस नहीं है। मौजूदा API अलग GST, TDS, रिफंड या अन्य समायोजन लाइनें उपलब्ध नहीं कराता। इस स्टेटमेंट में ऐसी कोई राशि अनुमान से नहीं जोड़ी गई है।',
    paid: 'भुगतान हो गया',
    pending: 'लंबित',
    processing: 'प्रोसेस हो रहा है',
    failed: 'असफल',
    reversed: 'वापस किया गया',
    calculating: 'गणना हो रही है',
    ready: 'तैयार',
    payoutCreated: 'भुगतान बनाया गया',
  },
} as const;

/**
 * Runtime guard for the self-scoped partner Finance response.
 * A backend or cache contract regression must fail closed, not show another partner's ledger.
 */
export function assertPartnerSettlementOwnership(
  settlements: readonly PayoutSettlement[],
  payeeId: string,
): readonly PayoutSettlement[] {
  if (!payeeId || settlements.some((row) => row.payeeId !== payeeId || row.payeeType !== 'partner')) {
    throw new Error('Settlement response does not belong to the authenticated partner.');
  }
  return settlements;
}

/** Map persisted settlement strings to safe, localized UI copy. */
export function settlementStatusKey(status: string): MessageKey {
  switch (status) {
    case 'CALCULATING': return 'more.settlementCalculating';
    case 'READY': return 'more.settlementReady';
    case 'PAYOUT_CREATED': return 'more.settlementPayoutCreated';
    case 'FAILED': return 'more.settlementFailed';
    default: return 'more.settlementUnknown';
  }
}

/** A database string may outlive the current mobile app's known payout states. */
export function payoutStatusKey(status: string): MessageKey {
  switch (status) {
    case 'PENDING': return 'more.payoutPending';
    case 'PROCESSING': return 'more.payoutProcessing';
    case 'SUCCESS': return 'more.payoutPaid';
    case 'FAILED': return 'more.payoutFailed';
    case 'REVERSED': return 'more.payoutReversed';
    default: return 'more.payoutUnknown';
  }
}

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function amount(value: unknown, lang: Lang): string {
  // API money is integer paisa. Never round malformed values into a believable amount.
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return '—';
  return new Intl.NumberFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function dateText(value: unknown, lang: Lang): string {
  if (typeof value !== 'string') return '—';
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '—';
  return new Date(timestamp).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function settlementStatus(status: PayoutSettlement['status'], lang: Lang): string {
  const copy = COPY[lang];
  switch (status) {
    case 'CALCULATING': return copy.calculating;
    case 'READY': return copy.ready;
    case 'PAYOUT_CREATED': return copy.payoutCreated;
    case 'FAILED': return copy.failed;
    default: return copy.unknownStatus;
  }
}

function payoutStatus(status: NonNullable<PayoutSettlement['payout']>['status'], lang: Lang): string {
  const copy = COPY[lang];
  switch (status) {
    case 'PENDING': return copy.pending;
    case 'PROCESSING': return copy.processing;
    case 'SUCCESS': return copy.paid;
    case 'FAILED': return copy.failed;
    case 'REVERSED': return copy.reversed;
    default: return copy.unknownStatus;
  }
}

/** Prefer the API's count, fall back to legacy IDs, and never invent zero for unknown data. */
export function settlementOrderCount(
  row: Pick<PayoutSettlement, 'orderCount' | 'orderIds'>,
): string {
  if (typeof row.orderCount === 'number' && Number.isSafeInteger(row.orderCount) && row.orderCount >= 0) {
    return String(row.orderCount);
  }
  return Array.isArray(row.orderIds) ? String(row.orderIds.length) : '—';
}

/** Build a print-safe statement from API fields only; this function never calculates fees or taxes. */
export function settlementStatementHtml(
  settlements: readonly PayoutSettlement[],
  options: StatementOptions,
): string {
  const copy = COPY[options.lang];
  const generatedAt = options.generatedAt ?? new Date();
  const partner = escapeHtml(options.partnerName?.trim() || 'Partner');
  const generated = dateText(generatedAt.toISOString(), options.lang);

  const rows = settlements.map((row) => {
    const payout = row.payout;
    let payoutSummary: string = copy.unknownPayout;
    let payoutDetails = '';
    if (payout === null) {
      payoutSummary = copy.noPayout;
    } else if (payout) {
      payoutSummary = payoutStatus(payout.status, options.lang);
      payoutDetails =
        '<div class="detail"><span>' + copy.payoutAmount + '</span><strong>' + amount(payout.amountPaisa, options.lang) + '</strong></div>' +
        '<div class="detail"><span>' + copy.method + '</span><strong>' + escapeHtml(String(payout.method || '—').toUpperCase()) + '</strong></div>' +
        (payout.gatewayPayoutId
          ? '<div class="detail"><span>' + copy.reference + '</span><strong>' + escapeHtml(payout.gatewayPayoutId) + '</strong></div>'
          : '') +
        '<div class="detail"><span>' + (payout.processedAt ? copy.processed : copy.recorded) + '</span><strong>' +
        dateText(payout.processedAt ?? payout.createdAt, options.lang) + '</strong></div>';
    }

    return '<section class="statement">' +
      '<div class="heading"><h2>' + escapeHtml(row.week) + '</h2><span class="badge">' + escapeHtml(settlementStatus(row.status, options.lang)) + '</span></div>' +
      '<div class="grid">' +
        '<div><span>' + copy.gross + '</span><strong>' + amount(row.grossPaisa, options.lang) + '</strong></div>' +
        '<div><span>' + copy.fee + '</span><strong>' + amount(row.deductionsPaisa, options.lang) + '</strong></div>' +
        '<div><span>' + copy.net + '</span><strong>' + amount(row.netPaisa, options.lang) + '</strong></div>' +
      '</div>' +
      '<div class="detail"><span>' + copy.orders + '</span><strong>' + settlementOrderCount(row) + '</strong></div>' +
      '<div class="payout"><div class="detail"><span>' + copy.payout + '</span><strong>' + escapeHtml(payoutSummary) + '</strong></div>' +
      payoutDetails + '</div>' +
      '</section>';
  }).join('');

  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + copy.title + '</title>' +
    '<style>' +
      '@page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{font:12px/1.45 -apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#17212b;margin:0;background:#fff}' +
      'h1{font-size:22px;margin:0 0 5px}.meta{color:#526170;margin:0 0 14px}.notice{background:#f5f7fa;border:1px solid #d9e0e8;padding:9px;border-radius:6px;margin:12px 0}' +
      '.statement{border:1px solid #d8dee7;border-radius:8px;padding:12px;margin:0 0 12px;page-break-inside:avoid}.heading{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}h2{font-size:15px;margin:0}.badge{border:1px solid #aab7c5;border-radius:20px;padding:3px 8px;font-size:10px}' +
      '.grid{display:flex;gap:8px;margin-bottom:8px}.grid>div{flex:1;min-width:0;background:#f7f9fb;border-radius:5px;padding:8px}.grid span,.detail span{display:block;color:#526170;font-size:10px}.grid strong,.detail strong{display:block;font-size:12px;overflow-wrap:anywhere}.detail{display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-top:1px solid #edf0f4}.detail strong{text-align:right}.payout{margin-top:8px;padding-top:3px;border-top:1px solid #d8dee7}.footer{border-top:1px solid #d8dee7;margin-top:16px;padding-top:10px;color:#526170;font-size:10px}' +
    '</style></head><body>' +
    '<h1>' + copy.title + '</h1>' +
    '<p class="meta">' + copy.partner + ': ' + partner + '<br>' + copy.generated + ': ' + escapeHtml(generated) + '</p>' +
    (options.stale ? '<p class="notice">' + copy.stale + '</p>' : '') +
    '<p class="notice">' + copy.note + '</p>' +
    (rows || '<p>' + copy.noRows + '</p>') +
    '<footer class="footer">' + copy.limitation + '</footer>' +
    '</body></html>';
}
