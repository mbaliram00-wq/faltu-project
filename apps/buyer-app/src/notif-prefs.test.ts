import { describe, it, expect } from 'vitest';
import { notifPrefs, toggleNotif, DEFAULT_NOTIF_PREFS, REQUIRED_CHANNELS } from './notif-prefs.js';

describe('notif prefs', () => {
  it('counts the channels that are currently on', () => {
    const v = notifPrefs({ order_updates: true, streak: false, challenges: true, marketing: false });
    expect(v.statusText).toBe('2 of 4 channels on');
    expect(v.required).toContain('order_updates');
  });

  it('toggle off a non-required channel flips the bit', () => {
    const next = toggleNotif(DEFAULT_NOTIF_PREFS, 'marketing', true);
    expect(next.marketing).toBe(true);
  });

  it('cannot turn off a required channel', () => {
    const next = toggleNotif(DEFAULT_NOTIF_PREFS, 'order_updates', false);
    expect(next).toBe(DEFAULT_NOTIF_PREFS);
    expect(REQUIRED_CHANNELS).toContain('order_updates');
  });
});
