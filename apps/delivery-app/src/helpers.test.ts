import { describe, expect, it } from 'vitest';
import {
  formatOrderForRider,
  orderStatusText,
  orderTotalDisplay,
  type OrderDetail,
} from './order-details.js';
import {
  formatShiftDuration,
  shiftStatsDisplay,
  isShiftActive,
  type ShiftStats,
} from './shift.js';
import {
  unreadCount,
  sortMessagesByTime,
  messagePreview,
  type InboxMessage,
} from './inbox.js';
import { RIDER_FAQ, SUPPORT_EMAIL, faqSearch, type FaqItem } from './help.js';
import { DEFAULT_SETTINGS, settingsDisplay, type RiderSettings } from './settings.js';

describe('order-details', () => {
  it('formatOrderForRider maps fields', () => {
    const detail = formatOrderForRider({
      id: 'abc',
      status: 'ASSIGNED',
      storeName: 'Store A',
      totalPaisa: 500,
      items: [{ name: 'Milk', quantity: 2, unitPricePaisa: 100 }],
    });
    expect(detail.id).toBe('abc');
    expect(detail.storeName).toBe('Store A');
    expect(detail.totalPaisa).toBe(500);
    expect(detail.items).toHaveLength(1);
  });

  it('orderStatusText maps known statuses', () => {
    expect(orderStatusText('ASSIGNED')).toBe('Pickup ready');
    expect(orderStatusText('IN_TRANSIT')).toBe('On the way');
    expect(orderStatusText('UNKNOWN')).toBe('UNKNOWN');
  });

  it('orderTotalDisplay formats paisa to rupees', () => {
    expect(orderTotalDisplay(500)).toBe('₹5');
    expect(orderTotalDisplay(1250)).toBe('₹13');
  });
});

describe('shift', () => {
  it('formatShiftDuration handles hours and minutes', () => {
    expect(formatShiftDuration(0)).toBe('0m');
    expect(formatShiftDuration(60)).toBe('1h');
    expect(formatShiftDuration(90)).toBe('1h 30m');
  });

  it('shiftStatsDisplay joins stats', () => {
    const stats: ShiftStats = {
      onlineHours: 4,
      deliveriesCompleted: 12,
      earningsPaisa: 48000,
      avgDeliveryMinutes: 22,
      rating: 4.7,
    };
    const display = shiftStatsDisplay(stats);
    expect(display).toContain('4h');
    expect(display).toContain('12');
    expect(display).toContain('₹480');
  });

  it('isShiftActive returns false for undefined', () => {
    expect(isShiftActive(undefined)).toBe(false);
  });
});

describe('inbox', () => {
  const msgs: InboxMessage[] = [
    { id: '1', from: 'dispatch', subject: 'A', body: 'Hello', timestamp: '2024-01-01T10:00:00Z', read: false },
    { id: '2', from: 'support', subject: 'B', body: 'World', timestamp: '2024-01-01T12:00:00Z', read: true },
  ];

  it('unreadCount counts unread', () => {
    expect(unreadCount(msgs)).toBe(1);
  });

  it('sortMessagesByTime sorts descending', () => {
    const sorted = sortMessagesByTime(msgs);
    expect(sorted[0]!.id).toBe('2');
  });

  it('messagePreview truncates long text', () => {
    expect(messagePreview('Hi', 10)).toBe('Hi');
    expect(messagePreview('A'.repeat(20), 10)).toBe('A'.repeat(9) + '…');
  });
});

describe('help', () => {
  it('RIDER_FAQ has items', () => {
    expect(RIDER_FAQ.length).toBeGreaterThan(0);
  });

  it('SUPPORT_EMAIL is set', () => {
    expect(SUPPORT_EMAIL).toContain('@');
  });

  it('faqSearch filters by query', () => {
    const results = faqSearch('online');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]!.question).toContain('online');
  });
});

describe('settings', () => {
  it('DEFAULT_SETTINGS has all fields', () => {
    expect(DEFAULT_SETTINGS.notifications).toBe(true);
    expect(DEFAULT_SETTINGS.vehicleType).toBe('bike');
  });

  it('settingsDisplay joins settings', () => {
    const display = settingsDisplay(DEFAULT_SETTINGS);
    expect(display).toContain('Notifications: On');
    expect(display).toContain('Vehicle: bike');
  });
});
