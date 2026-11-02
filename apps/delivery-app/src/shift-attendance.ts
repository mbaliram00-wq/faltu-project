/**
 * Phase 6 — policy-neutral shift and attendance domain primitives.
 *
 * These helpers validate shift occurrences and model one check-in/check-out
 * session. They do not create a roster, infer legal working hours, prove
 * physical presence, or change dispatch / payout eligibility.
 *
 * The caller must supply authoritative server timestamps for attendance
 * actions. Client-reported times and location evidence require a separate,
 * reviewed persistence and dispute policy before they can become pay inputs.
 */

export interface ShiftWindow {
  /** RFC 3339 instant with an explicit UTC marker or numeric offset. */
  startsAt: string;
  /** RFC 3339 instant with an explicit UTC marker or numeric offset. */
  endsAt: string;
}

export type ShiftWindowError =
  | 'INVALID_START_INSTANT'
  | 'INVALID_END_INSTANT'
  | 'END_NOT_AFTER_START';

export type ShiftWindowValidation =
  | { ok: true; startMs: number; endMs: number }
  | { ok: false; reason: ShiftWindowError };

export type ShiftOverlapResult =
  | { ok: true; overlaps: boolean }
  | { ok: false; side: 'left' | 'right'; reason: ShiftWindowError };

/**
 * Accept a strict RFC 3339 instant only when the offset is explicit.
 * Time-zone-free wall-clock values are rejected to avoid interpreting a
 * device/server local time differently across cities or environments.
 */
export function isValidOffsetInstant(value: unknown): value is string {
  if (typeof value !== 'string') return false;

  const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,3})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysByMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > daysByMonth[month - 1]!) return false;

  return Number.isFinite(Date.parse(value));
}

export function validateShiftWindow(window: ShiftWindow): ShiftWindowValidation {
  if (!isValidOffsetInstant(window.startsAt)) {
    return { ok: false, reason: 'INVALID_START_INSTANT' };
  }
  if (!isValidOffsetInstant(window.endsAt)) {
    return { ok: false, reason: 'INVALID_END_INSTANT' };
  }

  const startMs = Date.parse(window.startsAt);
  const endMs = Date.parse(window.endsAt);
  if (endMs <= startMs) return { ok: false, reason: 'END_NOT_AFTER_START' };

  return { ok: true, startMs, endMs };
}

/**
 * Compare two shift occurrences using half-open intervals [start, end).
 * Adjacent shifts are therefore allowed: one may end exactly when the next
 * begins. The caller is responsible for ensuring both shifts belong to the
 * same rider before using this as a double-booking check.
 */
export function compareShiftWindows(left: ShiftWindow, right: ShiftWindow): ShiftOverlapResult {
  const leftCheck = validateShiftWindow(left);
  if (!leftCheck.ok) return { ok: false, side: 'left', reason: leftCheck.reason };

  const rightCheck = validateShiftWindow(right);
  if (!rightCheck.ok) return { ok: false, side: 'right', reason: rightCheck.reason };

  return {
    ok: true,
    overlaps: leftCheck.startMs < rightCheck.endMs && rightCheck.startMs < leftCheck.endMs,
  };
}

export type AttendanceState =
  | { status: 'NOT_CHECKED_IN' }
  | { status: 'CHECKED_IN'; checkedInAt: string }
  | { status: 'CHECKED_OUT'; checkedInAt: string; checkedOutAt: string };

export type AttendanceAction =
  | { type: 'CHECK_IN'; at: string }
  | { type: 'CHECK_OUT'; at: string };

export type AttendanceTransitionError =
  | 'INVALID_TIMESTAMP'
  | 'INVALID_EXISTING_TIMESTAMP'
  | 'ALREADY_CHECKED_IN'
  | 'CHECK_IN_REQUIRED'
  | 'CHECK_OUT_BEFORE_CHECK_IN'
  | 'SESSION_ALREADY_CLOSED';

export type AttendanceTransitionResult =
  | { ok: true; state: AttendanceState }
  | { ok: false; reason: AttendanceTransitionError };

/**
 * Apply one attendance action to a single session. No automatic reopening,
 * grace period, rounding, geo-fence or correction rule is implied. A correction
 * must be an independently authorized and audited operation in a later phase.
 */
export function applyAttendanceAction(
  state: AttendanceState,
  action: AttendanceAction,
): AttendanceTransitionResult {
  if (!isValidOffsetInstant(action.at)) return { ok: false, reason: 'INVALID_TIMESTAMP' };

  if (state.status === 'NOT_CHECKED_IN') {
    if (action.type === 'CHECK_OUT') return { ok: false, reason: 'CHECK_IN_REQUIRED' };
    return { ok: true, state: { status: 'CHECKED_IN', checkedInAt: action.at } };
  }

  if (state.status === 'CHECKED_OUT') {
    return { ok: false, reason: 'SESSION_ALREADY_CLOSED' };
  }

  if (!isValidOffsetInstant(state.checkedInAt)) {
    return { ok: false, reason: 'INVALID_EXISTING_TIMESTAMP' };
  }

  if (action.type === 'CHECK_IN') {
    return { ok: false, reason: 'ALREADY_CHECKED_IN' };
  }

  if (Date.parse(action.at) <= Date.parse(state.checkedInAt)) {
    return { ok: false, reason: 'CHECK_OUT_BEFORE_CHECK_IN' };
  }

  return {
    ok: true,
    state: {
      status: 'CHECKED_OUT',
      checkedInAt: state.checkedInAt,
      checkedOutAt: action.at,
    },
  };
}
