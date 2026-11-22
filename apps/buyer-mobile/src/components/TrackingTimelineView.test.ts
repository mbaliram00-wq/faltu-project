import { describe, expect, it } from 'vitest';
import { stepTimesFromEvents, trackingTimeline } from '../utils/trackingTimeline';

describe('trackingTimeline', () => {
  it('uses translated status steps and ETA labels when a locale formatter is supplied', () => {
    const copy: Record<string, string> = {
      'status.STORE_ACCEPTED': 'स्टोर ने स्वीकार किया',
      'tracking.eta': 'अनुमानित समय',
    };
    const localized = trackingTimeline('STORE_ACCEPTED', '12 मिनट', (key) => copy[key] ?? key);
    expect(localized.steps[0].label).toBe('स्टोर ने स्वीकार किया');
    expect(localized.statusText).toContain('अनुमानित समय');
  });

  it('STORE_ACCEPTED → step 0 current', () => {
    const t = trackingTimeline('STORE_ACCEPTED', '12 min');
    expect(t.steps[0].current).toBe(true);
    expect(t.steps[0].done).toBe(false);
    expect(t.currentIndex).toBe(0);
    expect(t.statusText).toContain('Store accepted');
  });

  it('PICKING → step 1 current, step 0 done', () => {
    const t = trackingTimeline('PICKING', '10 min');
    expect(t.steps[1].current).toBe(true);
    expect(t.steps[0].done).toBe(true);
    expect(t.currentIndex).toBe(1);
  });

  it('PACKED → step 2 current, steps 0-1 done', () => {
    const t = trackingTimeline('PACKED', '8 min');
    expect(t.steps[2].current).toBe(true);
    expect(t.steps[0].done).toBe(true);
    expect(t.steps[1].done).toBe(true);
    expect(t.currentIndex).toBe(2);
  });

  it('IN_TRANSIT → maps to OUT_FOR_DELIVERY step 3 current', () => {
    const t = trackingTimeline('IN_TRANSIT', '5 min');
    expect(t.steps[3].current).toBe(true);
    expect(t.steps[3].id).toBe('OUT_FOR_DELIVERY');
    expect(t.steps[2].done).toBe(true);
    expect(t.currentIndex).toBe(3);
    expect(t.statusText).toContain('Out for delivery');
  });

  it('ASSIGNED → maps to OUT_FOR_DELIVERY step 3', () => {
    const t = trackingTimeline('ASSIGNED', '7 min');
    expect(t.steps[3].current).toBe(true);
    expect(t.currentIndex).toBe(3);
  });

  it('PICKED_UP → maps to OUT_FOR_DELIVERY step 3', () => {
    const t = trackingTimeline('PICKED_UP', '6 min');
    expect(t.steps[3].current).toBe(true);
    expect(t.currentIndex).toBe(3);
  });

  it('DELIVERED → step 4 current, all prior done, status "Delivered"', () => {
    const t = trackingTimeline('DELIVERED', '');
    expect(t.steps[4].current).toBe(true);
    expect(t.steps[4].done).toBe(false);
    expect(t.steps[3].done).toBe(true);
    expect(t.currentIndex).toBe(4);
    expect(t.statusText).toBe('Delivered');
  });

  it('does not invent an ETA when the server has not supplied one', () => {
    const t = trackingTimeline('OUT_FOR_DELIVERY', 'not available yet');
    expect(t.statusText).toBe('Out for delivery — ETA not available yet');
  });

  it('CREATED → no current step, "Awaiting confirmation"', () => {
    const t = trackingTimeline('CREATED', '');
    expect(t.currentIndex).toBe(-1);
    expect(t.statusText).toBe('Awaiting confirmation');
    expect(t.steps.every((s) => !s.current && !s.done)).toBe(true);
  });

  it('PENDING_PAYMENT → no current step', () => {
    const t = trackingTimeline('PENDING_PAYMENT', '');
    expect(t.currentIndex).toBe(-1);
    expect(t.statusText).toBe('Awaiting confirmation');
  });

  it('RETURN_REQUESTED → no current step', () => {
    const t = trackingTimeline('RETURN_REQUESTED', '');
    expect(t.currentIndex).toBe(-1);
  });

  it('CANCELLED → no current step', () => {
    const t = trackingTimeline('CANCELLED', '');
    expect(t.currentIndex).toBe(-1);
  });

  it('unknown status → no current step', () => {
    const t = trackingTimeline('RANDOM_STATUS', '');
    expect(t.currentIndex).toBe(-1);
    expect(t.statusText).toBe('Awaiting confirmation');
  });
});

describe('stepTimesFromEvents', () => {
  it('maps first event per step, normalizing dispatch statuses', () => {
    const times = stepTimesFromEvents([
      { toStatus: 'STORE_ACCEPTED', createdAt: '2026-10-05T10:00:00.000Z' },
      { toStatus: 'PACKED', createdAt: '2026-10-05T10:20:00.000Z' },
      { toStatus: 'ASSIGNED', createdAt: '2026-10-05T10:25:00.000Z' },
      { toStatus: 'IN_TRANSIT', createdAt: '2026-10-05T10:30:00.000Z' },
      { toStatus: 'DELIVERED', createdAt: '2026-10-05T10:45:00.000Z' },
    ]);
    expect(times['STORE_ACCEPTED']).toBe('2026-10-05T10:00:00.000Z');
    expect(times['PACKED']).toBe('2026-10-05T10:20:00.000Z');
    expect(times['OUT_FOR_DELIVERY']).toBe('2026-10-05T10:25:00.000Z');
    expect(times['DELIVERED']).toBe('2026-10-05T10:45:00.000Z');
    expect(times['PICKING']).toBeUndefined();
  });

  it('ignores non-step statuses and empty input', () => {
    expect(stepTimesFromEvents(undefined)).toEqual({});
    const times = stepTimesFromEvents([
      { toStatus: 'CANCELLED', createdAt: '2026-10-05T10:00:00.000Z' },
      { toStatus: 'PAYMENT_CONFIRMED', createdAt: '2026-10-05T10:01:00.000Z' },
    ]);
    expect(times).toEqual({});
  });
});
