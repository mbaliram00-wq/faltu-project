import { describe, expect, it } from 'vitest';
import {
  billLabelText,
  ctaLateText,
  ctaText,
  isLang,
  laneText,
  orderStatusText,
  relativeTimeText,
  t,
} from './i18n.js';

describe('t', () => {
  it('returns English and Hindi copy', () => {
    expect(t('en', 'tabs.orders')).toBe('Orders');
    expect(t('hi', 'tabs.orders')).toBe('ऑर्डर');
  });

  it('uses Faltu-owned copy for the business insights shortcut', () => {
    expect(t('en', 'tile.growth')).toBe('Business\nInsights');
    expect(t('hi', 'tile.growth')).toBe('कारोबार\nकी जानकारी');
  });

  it('localizes guided partner Help Centre labels and privacy guidance', () => {
    expect(t('en', 'support.title')).toBe('Help centre & support');
    expect(t('en', 'support.privacy')).toContain('UPI PINs');
    expect(t('en', 'support.loadFailed')).toContain('Retry');
    expect(t('hi', 'support.title')).toBe('सहायता केंद्र');
    expect(t('hi', 'support.privacy')).toContain('UPI PIN');
    expect(t('hi', 'support.loadFailed')).toContain('फिर कोशिश करें');
  });

  it('localizes partner settlement statement details', () => {
    expect(t('en', 'more.ordersIncluded', { n: 3 })).toBe('3 orders included');
    expect(t('hi', 'more.ordersIncluded', { n: 3 })).toBe('3 ऑर्डर शामिल');
    expect(t('en', 'more.noPayout')).toBe('No payout record yet');
    expect(t('hi', 'more.noPayout')).toBe('अभी भुगतान रिकॉर्ड नहीं है');
    expect(t('en', 'more.payoutDetailsUnavailable')).toContain('server version');
    expect(t('hi', 'more.payoutDetailsUnavailable')).toContain('सर्वर संस्करण');
    expect(t('hi', 'more.payoutProcessing')).toBe('प्रोसेस हो रहा है');
    expect(t('hi', 'more.payoutPaid')).toBe('भुगतान हो गया');
    expect(t('en', 'more.settlementsLoadFailed')).toContain('retry');
    expect(t('hi', 'more.settlementsLoadFailed')).toContain('फिर कोशिश करें');
    expect(t('hi', 'more.noSettlements')).toContain('अभी कोई सेटलमेंट नहीं है');
    expect(t('hi', 'more.settlementPayoutCreated')).toBe('भुगतान बनाया गया');
    expect(t('en', 'more.settlementUnknown')).toBe('Status unavailable');
    expect(t('hi', 'more.settlementUnknown')).toBe('स्थिति उपलब्ध नहीं');
    expect(t('en', 'more.payoutUnknown')).toBe('Status unavailable');
    expect(t('hi', 'more.payoutUnknown')).toBe('स्थिति उपलब्ध नहीं');
  });

  it('localizes partner statement PDF actions', () => {
    expect(t('en', 'more.exportPdf', { n: 50 })).toBe('Export PDF (50)');
    expect(t('hi', 'more.exportPdf', { n: 50 })).toBe('PDF साझा करें (50)');
    expect(t('en', 'more.statementExportUnavailable')).toContain('PDF');
    expect(t('hi', 'more.statementExportUnavailable')).toContain('PDF');
  });

  it('explains staff roster and admin-only controls in both languages', () => {
    expect(t('en', 'staff.rosterOnly')).toContain('does not create login access');
    expect(t('hi', 'staff.rosterOnly')).toContain('लॉगिन नहीं बनेगा');
    expect(t('en', 'staff.defaultKitchenRole')).toContain('kitchen staff only');
    expect(t('hi', 'staff.defaultKitchenRole')).toContain('केवल किचन स्टाफ');
    expect(t('en', 'staff.reactivationAdminOnly')).toContain('administrator');
    expect(t('hi', 'staff.reactivationAdminOnly')).toContain('एडमिन');
    expect(t('en', 'staff.removeBody')).toContain('does not notify');
  });

  it('interpolates variables and leaves unknown ones visible', () => {
    expect(t('en', 'notif.unread', { n: 3 })).toBe('3 unread');
    expect(t('en', 'notif.unread', {})).toBe('{n} unread');
  });
});

describe('isLang', () => {
  it('accepts only supported languages', () => {
    expect(isLang('en')).toBe(true);
    expect(isLang('hi')).toBe(true);
    expect(isLang('bho')).toBe(false);
    expect(isLang(null)).toBe(false);
  });
});

describe('ctaText', () => {
  it('mirrors the primary CTA set', () => {
    expect(ctaText('en', 'PAYMENT_CONFIRMED')).toBe('Accept');
    expect(ctaText('hi', 'STORE_ACCEPTED')).toBe('तैयारी शुरू करें');
    expect(ctaText('hi', 'PACKING')).toBe('तैयार करें');
    expect(ctaText('en', 'PACKED')).toBeNull();
  });
});

describe('orderStatusText', () => {
  it('keeps exact English statuses and bucket-level Hindi', () => {
    expect(orderStatusText('en', 'PICKING')).toBe('Picking');
    expect(orderStatusText('hi', 'PICKING')).toBe('तैयार हो रहा');
    expect(orderStatusText('hi', 'ASSIGNED')).toBe('राइडर नियुक्त');
    expect(orderStatusText('hi', 'REFUNDED')).toBe('रद्द');
  });

  it('never mislabels an unknown status as picked or cancelled', () => {
    expect(orderStatusText('hi', 'SEARCHING')).toBe('searching');
    expect(orderStatusText('hi', 'SOME_NEW_STATUS')).toBe('some new status');
  });
});

describe('laneText', () => {
  it('translates explicit lanes', () => {
    expect(laneText('en', 'picked')).toBe('Picked up');
    expect(laneText('hi', 'cancelled')).toBe('रद्द');
  });
});

describe('billLabelText', () => {
  it('localizes known bill rows and leaves internal labels untouched', () => {
    expect(billLabelText('en', 'Order Total')).toBe('Order Total');
    expect(billLabelText('hi', 'Order Total')).toBe('कुल राशि');
    expect(billLabelText('hi', 'Delivery fee')).toBe('डिलीवरी शुल्क');
    expect(billLabelText('hi', 'Some new row')).toBe('Some new row');
  });
});

describe('relativeTimeText', () => {
  const now = Date.parse('2026-10-24T12:00:00.000Z');

  it('uses localized buckets, not English fallbacks', () => {
    expect(relativeTimeText('en', '2026-10-24T09:00:00.000Z', now)).toBe('3h ago');
    expect(relativeTimeText('hi', '2026-10-24T09:00:00.000Z', now)).toBe('3 घंटे पहले');
    expect(relativeTimeText('hi', '2026-10-22T12:00:00.000Z', now)).toBe('2 दिन पहले');
  });

  it('returns empty text for missing or invalid timestamps', () => {
    expect(relativeTimeText('hi', null, now)).toBe('');
    expect(relativeTimeText('hi', 'not-a-date', now)).toBe('');
  });
});

describe('ctaLateText', () => {
  it('localizes the multi-day late tag', () => {
    expect(ctaLateText('en', '2d late')).toBe('2d late');
    expect(ctaLateText('hi', '3d late')).toBe('3 दिन देरी');
  });

  it('passes through other timer formats untouched', () => {
    expect(ctaLateText('hi', '+5:00')).toBe('+5:00');
    expect(ctaLateText('hi', '2:30')).toBe('2:30');
  });
});

describe('partner settlement copy', () => {
  it('explains which values the current partner statement does and does not contain', () => {
    expect(t('en', 'more.gross')).toBe('Food gross');
    expect(t('en', 'more.deductions')).toBe('Platform fee');
    expect(t('en', 'more.net')).toBe('Net payable');
    expect(t('en', 'more.settlementNote')).toContain('excludes delivery fees');
    expect(t('en', 'more.settlementNote')).toContain('does not provide separate GST, TDS');

    expect(t('hi', 'more.gross')).toBe('खाने की सकल बिक्री');
    expect(t('hi', 'more.deductions')).toBe('प्लेटफ़ॉर्म शुल्क');
    expect(t('hi', 'more.net')).toBe('देय शुद्ध राशि');
    expect(t('hi', 'more.settlementNote')).toContain('डिलीवरी शुल्क शामिल नहीं है');
  });
});

describe('handover keys', () => {
  it('has English and Hindi entries', () => {
    expect(t('en', 'handover.generate')).toBe('Generate pickup code');
    expect(t('hi', 'handover.generate')).toBe('पिकअप कोड बनाएँ');
    expect(t('en', 'handover.issued')).toBe('Pickup code issued');
    expect(t('hi', 'handover.instruction')).toContain('10 मिनट');
  });
});


describe('operational recovery copy', () => {
  it('localizes actions with case, dish and count context', () => {
    expect(t('en', 'support.replyLabel', { id: '123' })).toBe('Reply to case 123');
    expect(t('hi', 'support.replyLabel', { id: '123' })).toBe('केस 123 का जवाब');
    expect(t('hi', 'menu.restoreAllLabel', { n: 3 })).toContain('3');
    expect(t('hi', 'menu.hideDishLabel', { name: 'Dosa' })).toContain('Dosa');
    expect(t('hi', 'home.intakeUnknown')).toBe('स्थिति अपुष्ट');
    expect(t('hi', 'support.checking')).not.toBe(t('hi', 'support.empty'));
  });
});
