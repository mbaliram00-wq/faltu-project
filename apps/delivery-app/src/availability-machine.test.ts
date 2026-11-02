import { describe, expect, it } from 'vitest';
import {
  AVAILABILITY_REASSERT_MS,
  OPERATIONAL_INITIAL,
  READY_FIX_MAX_AGE_MS,
  isDispatchOnline,
  isOperationalBlocked,
  operationalLabel,
  operationalReduce,
  operationalRecovery,
  type OperationalEvent,
  type OperationalSnapshot,
} from './availability-machine.js';

/** Drive a full go-online happy path up to the given state. */
function onlineReady(): OperationalSnapshot {
  let s = operationalReduce(OPERATIONAL_INITIAL, { type: 'TOGGLE', online: true }, { intentOnline: true });
  s = operationalReduce(s, { type: 'READINESS', permission: 'granted', gpsEnabled: true }, { intentOnline: true });
  s = operationalReduce(s, { type: 'FIX', ok: true, ageMs: 1_000 }, { intentOnline: true });
  return s;
}

describe('availability machine', () => {
  it('starts offline with no confirmation', () => {
    expect(OPERATIONAL_INITIAL.state).toBe('OFFLINE');
    expect(OPERATIONAL_INITIAL.confirmedOnline).toBeNull();
  });

  it('goes online only through checking → acquiring → ready → server ok', () => {
    let s = operationalReduce(OPERATIONAL_INITIAL, { type: 'TOGGLE', online: true }, { intentOnline: true });
    expect(s.state).toBe('CHECKING');
    s = operationalReduce(s, { type: 'READINESS', permission: 'granted', gpsEnabled: true }, { intentOnline: true });
    expect(s.state).toBe('ACQUIRING');
    s = operationalReduce(s, { type: 'FIX', ok: true, ageMs: 1_000 }, { intentOnline: true });
    expect(s.state).toBe('READY');
    s = operationalReduce(s, { type: 'SERVER_OK', online: true }, { intentOnline: true, locationUsable: true });
    expect(s.state).toBe('ONLINE');
    expect(s.confirmedOnline).toBe(true);
    expect(isDispatchOnline(s, true)).toBe(true);
  });

  it('blocks on denied permission without ever reporting ready', () => {
    let s = operationalReduce(OPERATIONAL_INITIAL, { type: 'TOGGLE', online: true }, { intentOnline: true });
    s = operationalReduce(s, { type: 'READINESS', permission: 'denied', gpsEnabled: true }, { intentOnline: true });
    expect(s.state).toBe('PERMISSION_REQUIRED');
    expect(isOperationalBlocked(s.state)).toBe(true);
    expect(operationalRecovery(s.state)).toBe('ENABLE_LOCATION');
    expect(isDispatchOnline(s, true)).toBe(false);
  });

  it('blocks when GPS is off', () => {
    let s = operationalReduce(OPERATIONAL_INITIAL, { type: 'TOGGLE', online: true }, { intentOnline: true });
    s = operationalReduce(s, { type: 'READINESS', permission: 'granted', gpsEnabled: false }, { intentOnline: true });
    expect(s.state).toBe('GPS_DISABLED');
    expect(isOperationalBlocked(s.state)).toBe(true);
  });

  it('stays acquiring when the fix is stale', () => {
    let s = operationalReduce(OPERATIONAL_INITIAL, { type: 'TOGGLE', online: true }, { intentOnline: true });
    s = operationalReduce(s, { type: 'READINESS', permission: 'granted', gpsEnabled: true }, { intentOnline: true });
    s = operationalReduce(s, { type: 'FIX', ok: true, ageMs: READY_FIX_MAX_AGE_MS + 1 }, { intentOnline: true });
    expect(s.state).toBe('ACQUIRING');
  });

  it('retries acquiring when the fix fails', () => {
    let s = onlineReady();
    // intent still true, fix lost
    s = operationalReduce(s, { type: 'FIX', ok: false }, { intentOnline: true });
    expect(s.state).toBe('ACQUIRING');
  });

  it('never claims ONLINE when the server failed', () => {
    let s = onlineReady();
    s = operationalReduce(
      s,
      { type: 'SERVER_FAIL', online: true, message: 'timeout' },
      { intentOnline: true },
    );
    expect(s.state).toBe('FAILED');
    expect(s.confirmedOnline).not.toBe(true);
    expect(isDispatchOnline(s, true)).toBe(false);
    expect(operationalRecovery(s.state)).toBe('RETRY');
  });

  it('does not let a stale server OK override a newer offline intent', () => {
    let s = onlineReady();
    // rider toggles offline while the go-online request is in flight
    s = operationalReduce(s, { type: 'TOGGLE', online: false }, { intentOnline: false });
    expect(s.state).toBe('GOING_OFFLINE');
    s = operationalReduce(s, { type: 'SERVER_OK', online: true }, { intentOnline: false });
    expect(s.state).toBe('GOING_OFFLINE');
    expect(s.confirmedOnline).toBe(true); // server fact recorded, but state stays GOING_OFFLINE
    s = operationalReduce(s, { type: 'SERVER_OK', online: false }, { intentOnline: false });
    expect(s.state).toBe('OFFLINE');
    expect(s.confirmedOnline).toBe(false);
  });

  it('drops to RECONNECTING when location is lost while online', () => {
    let s = onlineReady();
    s = operationalReduce(s, { type: 'SERVER_OK', online: true }, { intentOnline: true, locationUsable: true });
    s = operationalReduce(s, { type: 'LOCATION_LOST' }, { intentOnline: true });
    expect(s.state).toBe('RECONNECTING');
    expect(s.confirmedOnline).toBe(true);
    s = operationalReduce(s, { type: 'REASSERT_OK' }, { intentOnline: true, locationUsable: true });
    expect(s.state).toBe('ONLINE');
  });

  it('marks RECONNECTING on a failed re-assert (availability TTL expiry risk)', () => {
    let s = onlineReady();
    s = operationalReduce(s, { type: 'SERVER_OK', online: true }, { intentOnline: true, locationUsable: true });
    s = operationalReduce(s, { type: 'REASSERT_FAIL', message: 'network' }, { intentOnline: true });
    expect(s.state).toBe('RECONNECTING');
    expect(s.confirmedOnline).toBe(true);
  });

  it('ignores REASSERT_OK when never confirmed online', () => {
    const s = operationalReduce(OPERATIONAL_INITIAL, { type: 'REASSERT_OK' }, { intentOnline: false });
    expect(s.state).toBe('OFFLINE');
  });

  it('RESET returns to the initial snapshot', () => {
    let s = onlineReady();
    s = operationalReduce(s, { type: 'RESET' });
    expect(s).toEqual(OPERATIONAL_INITIAL);
  });

  it('toggle offline from confirmed-online goes through GOING_OFFLINE', () => {
    let s = onlineReady();
    s = operationalReduce(s, { type: 'SERVER_OK', online: true }, { intentOnline: true, locationUsable: true });
    s = operationalReduce(s, { type: 'TOGGLE', online: false }, { intentOnline: false });
    expect(s.state).toBe('GOING_OFFLINE');
    s = operationalReduce(s, { type: 'SERVER_OK', online: false }, { intentOnline: false });
    expect(s.state).toBe('OFFLINE');
    expect(isDispatchOnline(s, true)).toBe(false);
  });

  it('has a human label for every state', () => {
    const states = [
      'OFFLINE', 'CHECKING', 'PERMISSION_REQUIRED', 'GPS_DISABLED', 'ACQUIRING',
      'READY', 'GOING_ONLINE', 'ONLINE', 'RECONNECTING', 'GOING_OFFLINE', 'FAILED',
    ] as const;
    for (const st of states) expect(operationalLabel(st)).toBeTruthy();
  });

  it('re-assert interval stays well inside the 300s server TTL', () => {
    expect(AVAILABILITY_REASSERT_MS).toBeLessThan(300_000);
    expect(AVAILABILITY_REASSERT_MS).toBeGreaterThan(0);
  });

  it('handles a random event without changing state (exhaustiveness smoke)', () => {
    const ev: OperationalEvent = { type: 'READINESS', permission: 'undetermined', gpsEnabled: true };
    const s = operationalReduce(OPERATIONAL_INITIAL, ev, { intentOnline: false });
    expect(s).toEqual(OPERATIONAL_INITIAL);
  });

  it('duplicate OFFLINE toggle is a no-op, not another GOING_OFFLINE roundtrip', () => {
    const s = operationalReduce(
      { state: 'OFFLINE', confirmedOnline: false },
      { type: 'TOGGLE', online: false },
      { intentOnline: false },
    );
    expect(s.state).toBe('OFFLINE');
    expect(s.confirmedOnline).toBe(false);
  });

  it('READINESS without a pending online intent is ignored', () => {
    const before: OperationalSnapshot = { state: 'OFFLINE', confirmedOnline: false };
    const s = operationalReduce(
      before,
      { type: 'READINESS', permission: 'granted', gpsEnabled: true },
      { intentOnline: false },
    );
    expect(s).toEqual(before);
  });

  it('READY with a fresh fix goes straight from CHECKING', () => {
    const s = operationalReduce(
      operationalReduce(OPERATIONAL_INITIAL, { type: 'TOGGLE', online: true }, { intentOnline: true }),
      { type: 'FIX', ok: true, ageMs: 5_000 },
      { intentOnline: true },
    );
    // CHECKING with a fresh fix is ready — no pointless ACQUIRING stop.
    expect(s.state).toBe('READY');
  });

  it('FIX events are ignored while the rider never asked to go online', () => {
    const before: OperationalSnapshot = { state: 'OFFLINE', confirmedOnline: false };
    const s = operationalReduce(before, { type: 'FIX', ok: true, ageMs: 1_000 }, { intentOnline: false });
    expect(s).toEqual(before);
  });

  it('a server OK while location is already unusable lands in RECONNECTING', () => {
    const ready = onlineReady();
    const s = operationalReduce(
      ready,
      { type: 'SERVER_OK', online: true },
      { intentOnline: true, locationUsable: false },
    );
    expect(s.state).toBe('RECONNECTING');
    expect(s.confirmedOnline).toBe(true);
    expect(isDispatchOnline(s, true)).toBe(false);
  });

  it('a server offline answer records the confirmation for real', () => {
    const ready = onlineReady();
    const s = operationalReduce(ready, { type: 'SERVER_OK', online: false }, { intentOnline: false });
    expect(s.state).toBe('OFFLINE');
    expect(s.confirmedOnline).toBe(false);
    expect(isDispatchOnline(s, true)).toBe(false);
  });

  it('SERVER_FAIL without a pending online intent rolls back to the confirmed truth', () => {
    const online: OperationalSnapshot = { state: 'ONLINE', confirmedOnline: true };
    const s = operationalReduce(
      online,
      { type: 'SERVER_FAIL', online: true, message: 'timeout' },
      { intentOnline: null },
    );
    expect(s.state).toBe('ONLINE');
    expect(s.confirmedOnline).toBe(true);
    expect(s.error).toBe('timeout');
    expect(isDispatchOnline(s, true)).toBe(true);
  });

  it('SERVER_FAIL with no prior confirmation fails rather than faking online', () => {
    const never: OperationalSnapshot = { state: 'OFFLINE', confirmedOnline: false };
    const s = operationalReduce(
      never,
      { type: 'SERVER_FAIL', online: true, message: 'kaboom' },
      { intentOnline: null },
    );
    expect(s.state).toBe('FAILED');
    expect(operationalRecovery(s.state)).toBe('RETRY');
    expect(s.error).toBe('kaboom');
  });

  it('LOCATION_LOST while never online is a no-op', () => {
    const before: OperationalSnapshot = { state: 'OFFLINE', confirmedOnline: false };
    const s = operationalReduce(before, { type: 'LOCATION_LOST' });
    expect(s).toEqual(before);
  });

  it('REASSERT_OK while location is usable restores ONLINE', () => {
    const online: OperationalSnapshot = { state: 'ONLINE', confirmedOnline: true };
    const lost = operationalReduce(online, { type: 'LOCATION_LOST' });
    expect(lost.state).toBe('RECONNECTING');
    const s = operationalReduce(lost, { type: 'REASSERT_OK' }, { locationUsable: true });
    expect(s.state).toBe('ONLINE');
    expect(isDispatchOnline(s, true)).toBe(true);
  });

  it('REASSERT_OK while location is still unusable stays in RECONNECTING', () => {
    const online: OperationalSnapshot = { state: 'ONLINE', confirmedOnline: true };
    const lost = operationalReduce(online, { type: 'LOCATION_LOST' });
    const s = operationalReduce(lost, { type: 'REASSERT_OK' }, { locationUsable: false });
    expect(s.state).toBe('RECONNECTING');
  });

  it('FIX noise while ONLINE does not demote the state', () => {
    const online: OperationalSnapshot = { state: 'ONLINE', confirmedOnline: true };
    const s = operationalReduce(
      online,
      { type: 'FIX', ok: false },
      { intentOnline: true },
    );
    expect(s.state).toBe('ONLINE');
    const stale = operationalReduce(online, { type: 'FIX', ok: true, ageMs: 99_999 }, { intentOnline: true });
    expect(stale.state).toBe('ONLINE');
  });
});
