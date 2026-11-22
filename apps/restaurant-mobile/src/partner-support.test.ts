import { describe, expect, it } from 'vitest';
import {
  PARTNER_SUPPORT_TOPICS,
  formatPartnerSupportMessage,
  formatPartnerSupportSubject,
  getPartnerSupportTopic,
} from '@faltu/utils/partner-support';

describe('partner support centre topics', () => {
  it('offers only the supported partner issue categories', () => {
    expect(PARTNER_SUPPORT_TOPICS.map((topic) => topic.id)).toEqual([
      'orders', 'menu', 'payout', 'outlet', 'app',
    ]);
    expect(getPartnerSupportTopic('unknown')).toBeNull();
  });

  it('keeps payout and account guidance away from secrets', () => {
    expect(getPartnerSupportTopic('payout')?.guidance).toContain('Never share bank details, UPI PIN or OTP');
    expect(getPartnerSupportTopic('outlet')?.guidance).toContain('Never share passwords or OTPs');
    expect(getPartnerSupportTopic('app')?.guidance).toContain('Never share tokens or passwords');
  });

  it('prefixes a concise subject with the selected category and respects API limits', () => {
    expect(formatPartnerSupportSubject('orders', 'Order cancelled')).toBe('Orders & delivery: Order cancelled');
    expect(formatPartnerSupportSubject('payout', '  Payment missing  ', 'hi')).toBe('पेआउट और सेटलमेंट: Payment missing');
    expect(formatPartnerSupportSubject('orders', '  ')).toBe('');
    expect(formatPartnerSupportSubject('unknown', 'Cannot login')).toBe('');
    expect(formatPartnerSupportSubject('app', 'x'.repeat(140))).toHaveLength(120);
  });

  it('adds a readable category heading to the case thread message', () => {
    expect(formatPartnerSupportMessage('menu', 'Item is not visible')).toBe(
      'Topic: Menu & item visibility\n\nItem is not visible',
    );
    expect(formatPartnerSupportMessage('orders', 'समस्या', 'hi')).toBe(
      'विषय: ऑर्डर और डिलीवरी\n\nसमस्या',
    );
    expect(formatPartnerSupportMessage('orders', '  ')).toBe('');
  });
});
