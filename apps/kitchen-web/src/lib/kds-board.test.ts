import { describe, expect, it } from 'vitest';
import {
  bucketOf,
  classifyDelay,
  delayLabel,
  elapsedSeconds,
  formatElapsed,
  sortForKitchen,
} from './kds-board';

describe('bucketOf', () => {
  it('maps supported kitchen statuses', () => {
    expect(bucketOf('PAYMENT_CONFIRMED')).toBe('NEW');
    expect(bucketOf('STORE_ACCEPTED')).toBe('PREPARING');
    expect(bucketOf('PICKING')).toBe('PREPARING');
    expect(bucketOf('PACKED')).toBe('READY');
  });

  it('routes non-kitchen statuses to OTHER', () => {
    expect(bucketOf('DELIVERED')).toBe('OTHER');
    expect(bucketOf('CANCELLED')).toBe('OTHER');
    expect(bucketOf('nonsense')).toBe('OTHER');
  });
});

describe('elapsedSeconds / formatElapsed', () => {
  const NOW = Date.parse('2026-09-18T12:00:00Z');

  it('computes elapsed from a server timestamp', () => {
    expect(elapsedSeconds('2026-09-18T11:59:30Z', NOW)).toBe(30);
  });

  it('returns null for missing or invalid input', () => {
    expect(elapsedSeconds(null, NOW)).toBeNull();
    expect(elapsedSeconds(undefined, NOW)).toBeNull();
    expect(elapsedSeconds('not-a-date', NOW)).toBeNull();
  });

  it('clamps negative (clock skew) to zero', () => {
    expect(elapsedSeconds('2026-09-18T12:05:00Z', NOW)).toBe(0);
  });

  it('formats m:ss and h:mm:ss', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(65)).toBe('1:05');
    expect(formatElapsed(3725)).toBe('1:02:05');
    expect(formatElapsed(null)).toBe('');
  });
});

describe('classifyDelay / delayLabel', () => {
  it('bands at the default thresholds', () => {
    expect(classifyDelay(0)).toBe('NORMAL');
    expect(classifyDelay(7)).toBe('NORMAL');
    expect(classifyDelay(8)).toBe('AT_RISK');
    expect(classifyDelay(14)).toBe('AT_RISK');
    expect(classifyDelay(15)).toBe('DELAYED');
    expect(classifyDelay(24)).toBe('DELAYED');
    expect(classifyDelay(25)).toBe('CRITICAL');
    expect(classifyDelay(120)).toBe('CRITICAL');
  });

  it('honours custom thresholds', () => {
    expect(classifyDelay(5, { atRisk: 3, delayed: 4, critical: 6 })).toBe('DELAYED');
  });

  it('NORMAL has no label so nothing renders for healthy lines', () => {
    expect(delayLabel('NORMAL')).toBe('');
    expect(delayLabel('DELAYED')).toBe('DELAYED');
  });
});

describe('sortForKitchen', () => {
  it('puts NEW first, then PREPARING, READY, OTHER', () => {
    const out = sortForKitchen([
      { id: 'r', status: 'PACKED', createdAt: '2026-09-18T11:00:00Z' },
      { id: 'n', status: 'PAYMENT_CONFIRMED', createdAt: '2026-09-18T11:50:00Z' },
      { id: 'p', status: 'PICKING', createdAt: '2026-09-18T11:30:00Z' },
      { id: 'd', status: 'DELIVERED', createdAt: '2026-09-18T10:00:00Z' },
    ]);
    expect(out.map((o) => o.id)).toEqual(['n', 'p', 'r', 'd']);
  });

  it('orders oldest-first within a lane', () => {
    const out = sortForKitchen([
      { id: 'newer', status: 'PICKING', createdAt: '2026-09-18T11:40:00Z' },
      { id: 'older', status: 'PICKING', createdAt: '2026-09-18T11:10:00Z' },
    ]);
    expect(out.map((o) => o.id)).toEqual(['older', 'newer']);
  });

  it('is stable for identical keys', () => {
    const out = sortForKitchen([
      { id: 'a', status: 'PACKED', createdAt: '2026-09-18T11:00:00Z' },
      { id: 'b', status: 'PACKED', createdAt: '2026-09-18T11:00:00Z' },
    ]);
    expect(out.map((o) => o.id)).toEqual(['a', 'b']);
  });
});
