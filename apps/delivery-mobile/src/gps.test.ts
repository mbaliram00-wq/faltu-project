/**
 * GPS acquisition contract: typed codes (GPS_DISABLED / GPS_TIMEOUT /
 * LOCATION_PERMISSION), no mid-shift dialog, services switch first, timeout
 * cap. expo-location is mocked — the real one touches OS location services.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const perm = vi.fn();
const requestPerm = vi.fn();
const services = vi.fn();
const fix = vi.fn();

vi.mock('expo-location', () => ({
  getForegroundPermissionsAsync: (...a: unknown[]) => perm(...a),
  requestForegroundPermissionsAsync: (...a: unknown[]) => requestPerm(...a),
  hasServicesEnabledAsync: (...a: unknown[]) => services(...a),
  getCurrentPositionAsync: (...a: unknown[]) => fix(...a),
  Accuracy: { Balanced: 3, High: 4 },
}));

import {
  GPS_DISABLED_CODE,
  GPS_FIX_TIMEOUT_MS,
  GPS_TIMEOUT_CODE,
  getDevicePosition,
  canUseDeviceLocation,
  sanitizeGpsDiagnostics,
} from './api';

type PermResult = { status: string; canAskAgain?: boolean };
const granted: PermResult = { status: 'granted', canAskAgain: true };
const denied: PermResult = { status: 'denied', canAskAgain: true };

beforeEach(() => {
  perm.mockResolvedValue(granted);
  services.mockResolvedValue(true);
  fix.mockResolvedValue({
    coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 20 },
    timestamp: Date.parse('2026-10-31T03:00:00.000Z'),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('getDevicePosition', () => {
  it('granted + services on → returns coordinates', async () => {
    await expect(getDevicePosition()).resolves.toEqual({
      lat: 12.9716,
      lng: 77.5946,
      accuracyM: 20,
      capturedAt: '2026-10-31T03:00:00.000Z',
    });
    // No permission dialog when already granted.
    expect(requestPerm).not.toHaveBeenCalled();
  });

  it('GPS switch off → GPS_DISABLED without asking permission or fixing', async () => {
    services.mockResolvedValue(false);
    await expect(getDevicePosition()).rejects.toMatchObject({ code: GPS_DISABLED_CODE });
    expect(requestPerm).not.toHaveBeenCalled();
    expect(fix).not.toHaveBeenCalled();
  });

  it('denied, no explicit enable request → LOCATION_PERMISSION, no OS prompt', async () => {
    perm.mockResolvedValue(denied);
    await expect(getDevicePosition()).rejects.toMatchObject({ code: 'LOCATION_PERMISSION' });
    expect(requestPerm).not.toHaveBeenCalled();
  });

  it('denied + requestIfDenied → asks once, surfaces canAskAgain=false when permanent', async () => {
    perm.mockResolvedValue(denied);
    requestPerm.mockResolvedValue({ status: 'denied', canAskAgain: false });
    await expect(getDevicePosition({ requestIfDenied: true })).rejects.toMatchObject({
      code: 'LOCATION_PERMISSION',
      canAskAgain: false,
    });
    expect(requestPerm).toHaveBeenCalledTimes(1);
  });

  it('undetermined → asks once then fixes', async () => {
    perm.mockResolvedValue({ status: 'undetermined' });
    requestPerm.mockResolvedValue(granted);
    await expect(getDevicePosition()).resolves.toMatchObject({ lat: 12.9716, lng: 77.5946, accuracyM: 20 });
    expect(fix).toHaveBeenCalledTimes(1);
  });

  it('hangs past the cap → GPS_TIMEOUT (the old code waited forever)', async () => {
    vi.useFakeTimers();
    fix.mockReturnValue(new Promise(() => {}));
    const attempt = getDevicePosition();
    const failure = expect(attempt).rejects.toMatchObject({ code: GPS_TIMEOUT_CODE });
    await vi.advanceTimersByTimeAsync(GPS_FIX_TIMEOUT_MS + 1);
    await failure;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the 30-second timeout after a fast GPS fix', async () => {
    vi.useFakeTimers();
    await expect(getDevicePosition()).resolves.toMatchObject({ accuracyM: 20 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not pop the Android accuracy dialog mid-shift', async () => {
    await getDevicePosition();
    expect(fix).toHaveBeenCalledWith(expect.objectContaining({ mayShowUserSettingsDialog: false }));
  });

  it('native "current location is unavailable" → LOCATION_UNAVAILABLE (field report)', async () => {
    fix.mockRejectedValue(
      Object.assign(new Error('Current location is unavailable. Make sure that location services are enabled'), {
        code: 'ERR_CURRENT_LOCATION_IS_UNAVAILABLE',
      }),
    );
    await expect(getDevicePosition()).rejects.toMatchObject({ code: 'LOCATION_UNAVAILABLE' });
  });

  it('native "location unknown" → LOCATION_UNAVAILABLE', async () => {
    fix.mockRejectedValue(Object.assign(new Error('Current location is unknown'), { code: 'ERR_LOCATION_UNKNOWN' }));
    await expect(getDevicePosition()).rejects.toMatchObject({ code: 'LOCATION_UNAVAILABLE' });
  });

  it('native "not authorized" → LOCATION_PERMISSION', async () => {
    fix.mockRejectedValue(
      Object.assign(new Error('Not authorized to use location services'), { code: 'ERR_LOCATION_UNAUTHORIZED' }),
    );
    await expect(getDevicePosition()).rejects.toMatchObject({ code: 'LOCATION_PERMISSION' });
  });

  it('GPS diagnostics strip coordinates, credentials and free-form messages', () => {
    expect(
      sanitizeGpsDiagnostics({
        accuracyM: 12.5,
        latencyMs: 80,
        lat: 26.7,
        lng: 85.1,
        token: 'secret',
        message: 'private native message',
        code: 'GPS_TIMEOUT',
      }),
    ).toEqual({ accuracyM: 12.5, latencyMs: 80, code: 'GPS_TIMEOUT' });
  });

  it('device location is supported on this build', () => {
    expect(canUseDeviceLocation()).toBe(true);
  });
});
