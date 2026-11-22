import { describe, expect, it } from 'vitest';
import { localizedStatusLabel, statusLabel } from './statusLabel';

describe('localizedStatusLabel', () => {
  it('uses the selected locale for known server statuses', () => {
    expect(localizedStatusLabel('PAYMENT_CONFIRMED', (key) => ({
      'status.PAYMENT_CONFIRMED': 'भुगतान मिल गया',
    }[key] ?? key))).toBe('भुगतान मिल गया');
  });

  it('falls back to a readable label when a newer server enum has no translation', () => {
    expect(localizedStatusLabel('NEW_SERVER_STATE', (key) => key)).toBe('New server state');
    expect(statusLabel('PAYMENT_CONFIRMED')).toBe('Payment confirmed');
  });
});
