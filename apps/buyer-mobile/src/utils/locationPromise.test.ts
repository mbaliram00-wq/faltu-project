import { describe, it, expect } from 'vitest';
import { locationSubtitle } from './locationPromise';

const open = (etaMinutes: number | null) => ({ etaMinutes, openNow: true, openLocal: '07:00' });
const closed = { etaMinutes: 10, openNow: false, openLocal: '07:00' };

describe('locationSubtitle', () => {
  it('open city with a SLA → ~N min', () => {
    expect(locationSubtitle({ serviceable: true, serviceError: null, delivery: open(10) })).toBe('~10 min');
  });

  it('closed city → opens at the next hour, never an ETA', () => {
    expect(locationSubtitle({ serviceable: true, serviceError: null, delivery: closed })).toBe('Opens 07:00');
  });

  it('closed with no hours → null (caller keeps its own line)', () => {
    expect(
      locationSubtitle({ serviceable: true, serviceError: null, delivery: { ...closed, openLocal: '' } }),
    ).toBeNull();
  });

  it('open but no ETA → null, never an invented number', () => {
    expect(locationSubtitle({ serviceable: true, serviceError: null, delivery: open(null) })).toBeNull();
  });

  it('out of range → null (LocationBar says "Not delivering here")', () => {
    expect(locationSubtitle({ serviceable: false, serviceError: null, delivery: open(10) })).toBeNull();
  });

  it('failed check → null, even when a stale delivery is on hand', () => {
    expect(
      locationSubtitle({ serviceable: null, serviceError: 'Service check failed: 401', delivery: open(10) }),
    ).toBeNull();
  });

  it('no delivery context yet → null', () => {
    expect(locationSubtitle({ serviceable: null, serviceError: null, delivery: null })).toBeNull();
  });
});
