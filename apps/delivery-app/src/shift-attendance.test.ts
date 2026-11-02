import { describe, expect, it } from 'vitest';
import {
  applyAttendanceAction,
  compareShiftWindows,
  isValidOffsetInstant,
  validateShiftWindow,
  type AttendanceState,
} from './shift-attendance.js';

describe('offset-aware shift windows', () => {
  it('accepts RFC 3339 instants with an explicit offset', () => {
    expect(isValidOffsetInstant('2026-10-31T08:30:00+05:30')).toBe(true);
    expect(isValidOffsetInstant('2026-10-31T03:00:00Z')).toBe(true);
  });

  it('rejects local wall-clock strings and impossible calendar dates', () => {
    expect(isValidOffsetInstant('2026-10-31T08:30:00')).toBe(false);
    expect(isValidOffsetInstant('2026-02-30T08:30:00Z')).toBe(false);
    expect(isValidOffsetInstant('not-a-time')).toBe(false);
  });

  it('compares offset timestamps as absolute instants', () => {
    expect(
      compareShiftWindows(
        { startsAt: '2026-10-31T08:00:00+05:30', endsAt: '2026-10-31T10:00:00+05:30' },
        { startsAt: '2026-10-31T02:45:00Z', endsAt: '2026-10-31T04:00:00Z' },
      ),
    ).toEqual({ ok: true, overlaps: true });
  });

  it('requires the shift end to be later than the start', () => {
    expect(
      validateShiftWindow({
        startsAt: '2026-10-31T08:00:00+05:30',
        endsAt: '2026-10-31T08:00:00+05:30',
      }),
    ).toEqual({ ok: false, reason: 'END_NOT_AFTER_START' });
  });

  it('detects overlapping windows', () => {
    expect(
      compareShiftWindows(
        { startsAt: '2026-10-31T08:00:00Z', endsAt: '2026-10-31T12:00:00Z' },
        { startsAt: '2026-10-31T11:59:00Z', endsAt: '2026-10-31T15:00:00Z' },
      ),
    ).toEqual({ ok: true, overlaps: true });
  });

  it('allows adjacent windows using half-open interval semantics', () => {
    expect(
      compareShiftWindows(
        { startsAt: '2026-10-31T08:00:00Z', endsAt: '2026-10-31T12:00:00Z' },
        { startsAt: '2026-10-31T12:00:00Z', endsAt: '2026-10-31T16:00:00Z' },
      ),
    ).toEqual({ ok: true, overlaps: false });
  });

  it('does not treat invalid windows as non-overlapping', () => {
    expect(
      compareShiftWindows(
        { startsAt: '2026-10-31T08:00:00', endsAt: '2026-10-31T12:00:00Z' },
        { startsAt: '2026-10-31T12:00:00Z', endsAt: '2026-10-31T16:00:00Z' },
      ),
    ).toEqual({ ok: false, side: 'left', reason: 'INVALID_START_INSTANT' });
  });
});

describe('single-session attendance lifecycle', () => {
  const notCheckedIn: AttendanceState = { status: 'NOT_CHECKED_IN' };

  it('records a check-in without mutating the input state', () => {
    expect(
      applyAttendanceAction(notCheckedIn, {
        type: 'CHECK_IN',
        at: '2026-10-31T08:00:00+05:30',
      }),
    ).toEqual({
      ok: true,
      state: { status: 'CHECKED_IN', checkedInAt: '2026-10-31T08:00:00+05:30' },
    });
    expect(notCheckedIn).toEqual({ status: 'NOT_CHECKED_IN' });
  });

  it('requires check-in before check-out', () => {
    expect(
      applyAttendanceAction(notCheckedIn, {
        type: 'CHECK_OUT',
        at: '2026-10-31T17:00:00+05:30',
      }),
    ).toEqual({ ok: false, reason: 'CHECK_IN_REQUIRED' });
  });

  it('rejects duplicate check-in and checkout before or at check-in time', () => {
    const checkedIn: AttendanceState = {
      status: 'CHECKED_IN',
      checkedInAt: '2026-10-31T08:00:00Z',
    };
    expect(
      applyAttendanceAction(checkedIn, {
        type: 'CHECK_IN',
        at: '2026-10-31T08:01:00Z',
      }),
    ).toEqual({ ok: false, reason: 'ALREADY_CHECKED_IN' });
    expect(
      applyAttendanceAction(checkedIn, {
        type: 'CHECK_OUT',
        at: '2026-10-31T08:00:00Z',
      }),
    ).toEqual({ ok: false, reason: 'CHECK_OUT_BEFORE_CHECK_IN' });
  });

  it('closes a checked-in session and does not allow it to reopen', () => {
    const checkedIn: AttendanceState = {
      status: 'CHECKED_IN',
      checkedInAt: '2026-10-31T08:00:00Z',
    };
    const result = applyAttendanceAction(checkedIn, {
      type: 'CHECK_OUT',
      at: '2026-10-31T17:00:00Z',
    });
    expect(result).toEqual({
      ok: true,
      state: {
        status: 'CHECKED_OUT',
        checkedInAt: '2026-10-31T08:00:00Z',
        checkedOutAt: '2026-10-31T17:00:00Z',
      },
    });
    if (!result.ok) throw new Error('Expected check-out to succeed');
    expect(
      applyAttendanceAction(result.state, {
        type: 'CHECK_IN',
        at: '2026-10-31T18:00:00Z',
      }),
    ).toEqual({ ok: false, reason: 'SESSION_ALREADY_CLOSED' });
  });

  it('fails closed when persisted check-in time is malformed', () => {
    expect(
      applyAttendanceAction(
        { status: 'CHECKED_IN', checkedInAt: 'not-a-timestamp' },
        { type: 'CHECK_OUT', at: '2026-10-31T17:00:00Z' },
      ),
    ).toEqual({ ok: false, reason: 'INVALID_EXISTING_TIMESTAMP' });
  });

  it('rejects invalid timestamps', () => {
    expect(
      applyAttendanceAction(notCheckedIn, { type: 'CHECK_IN', at: '2026-10-31T08:00:00' }),
    ).toEqual({ ok: false, reason: 'INVALID_TIMESTAMP' });
  });
});
