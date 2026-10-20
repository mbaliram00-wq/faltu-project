/**
 * Background tracker start: expo refuses a foreground-service start on a cold
 * start (its foreground flag is set by OnActivityEntersForeground, which
 * fires before the JS bundle loads). The tracker must fall back to the
 * background-permission path instead of leaving the delivery untracked.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-task-manager', () => ({ defineTask: () => {}, isTaskDefined: () => true }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => 'token' }));

const start = vi.fn();
const stop = vi.fn();
const hasStarted = vi.fn();

vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
  requestForegroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
  getCurrentPositionAsync: async () => ({ coords: { latitude: 1, longitude: 2 } }),
  hasServicesEnabledAsync: async () => true,
  getBackgroundPermissionsAsync: async () => ({ status: 'granted' }),
  requestBackgroundPermissionsAsync: async () => ({ status: 'granted' }),
  hasStartedLocationUpdatesAsync: (...a: unknown[]) => hasStarted(...a),
  startLocationUpdatesAsync: (...a: unknown[]) => start(...a),
  stopLocationUpdatesAsync: (...a: unknown[]) => stop(...a),
}));

import { startBackgroundLocation } from './backgroundLocation';

beforeEach(() => {
  start.mockReset();
  stop.mockReset();
  hasStarted.mockReset();
  hasStarted.mockResolvedValue(false);
});

describe('startBackgroundLocation', () => {
  it('starts the foreground service when expo allows it', async () => {
    start.mockResolvedValue(undefined);
    await expect(startBackgroundLocation()).resolves.toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][1]).toHaveProperty('foregroundService');
  });

  it('falls back to the background-permission path on a cold start', async () => {
    start
      .mockRejectedValueOnce(
        new Error(
          "Call to function 'ExpoLocation.startLocationUpdatesAsync' has been rejected.\n→ Caused by: Foreground service cannot be started when the application is in the background",
        ),
      )
      .mockResolvedValueOnce(undefined);
    await expect(startBackgroundLocation()).resolves.toBe(true);
    expect(start).toHaveBeenCalledTimes(2);
    // Second attempt has no foregroundService option — background permission path.
    expect(start.mock.calls[1][1]).not.toHaveProperty('foregroundService');
  });

  it('unregisters a persisted task first (expo reuses a dead consumer)', async () => {
    hasStarted.mockResolvedValue(true);
    start.mockResolvedValue(undefined);
    await expect(startBackgroundLocation()).resolves.toBe(true);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('reports failure instead of throwing when the OS refuses', async () => {
    start.mockRejectedValue(new Error('boom'));
    await expect(startBackgroundLocation()).resolves.toBe(false);
  });
});
