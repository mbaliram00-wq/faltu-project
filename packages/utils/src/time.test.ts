import { describe, it, expect } from 'vitest';
import { localTimeHm, hmToMinutes, localMinutes, localHours } from './time.js';

describe('localTimeHm', () => {
  it('renders city-local wall clock', () => {
    expect(localTimeHm(new Date('2026-08-02T14:00:00Z'), 'Asia/Kolkata')).toBe('19:30');
    expect(localTimeHm(new Date('2026-08-02T18:30:00Z'), 'Asia/Kolkata')).toBe('00:00');
  });

  it('handles DST (America/New_York)', () => {
    expect(localTimeHm(new Date('2026-07-02T04:00:00Z'), 'America/New_York')).toBe('00:00'); // EDT = UTC-4
    expect(localTimeHm(new Date('2026-01-02T05:00:00Z'), 'America/New_York')).toBe('00:00'); // EST = UTC-5
  });
});

describe('hmToMinutes', () => {
  it('parses HH:MM', () => {
    expect(hmToMinutes('09:30')).toBe(570);
    expect(hmToMinutes('9:05')).toBe(545);
  });

  it('rejects malformed input', () => {
    expect(hmToMinutes('99:00')).toBeNull();
    expect(hmToMinutes('12:60')).toBeNull();
    expect(hmToMinutes('noon')).toBeNull();
  });
});

describe('localMinutes / localHours', () => {
  it('converts through the city timezone', () => {
    const t = new Date('2026-08-02T14:00:00Z'); // 19:30 IST
    expect(localMinutes(t, 'Asia/Kolkata')).toBe(19 * 60 + 30);
    expect(localHours(t, 'Asia/Kolkata')).toBe(19);
  });
});
