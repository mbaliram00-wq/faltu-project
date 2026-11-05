/**
 * The background task body: one OS-delivered fix → one POST to the real
 * ingest endpoint, authenticated with the keychain token. This is the link
 * a device can only prove when the OS actually delivers a location.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-task-manager', () => ({ defineTask: () => {}, isTaskDefined: () => true }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => 'test-token' }));

import { handleBackgroundLocationUpdate } from './backgroundLocation';
import { API_BASE } from './api';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200 });
  (globalThis as { fetch: unknown }).fetch = fetchMock;
});

describe('handleBackgroundLocationUpdate', () => {
  it('posts the fix (expo v18 shape: locations[0].coords) with the bearer token', async () => {
    await handleBackgroundLocationUpdate({
      locations: [{
        coords: { latitude: 26.73954, longitude: 85.17616, accuracy: 15.9 },
        timestamp: Date.parse('2026-10-31T03:00:00.000Z'),
      }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API_BASE}/dispatch/location`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-token');
    expect(JSON.parse(String(init.body))).toEqual({
      lat: 26.73954,
      lng: 85.17616,
      accuracy: 15.9,
      at: '2026-10-31T03:00:00.000Z',
    });
  });

  it('still accepts the legacy flat coords shape', async () => {
    await handleBackgroundLocationUpdate({ coords: { latitude: 28.4735, longitude: 77.0425 } });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ lat: 28.4735, lng: 77.0425 });
  });

  it('sends nothing for non-finite or out-of-range coordinates', async () => {
    await handleBackgroundLocationUpdate({ coords: { latitude: Number.NaN, longitude: 0 } });
    await handleBackgroundLocationUpdate({ coords: { latitude: 91, longitude: 0 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing when the OS reports an error', async () => {
    await handleBackgroundLocationUpdate(undefined, new Error('provider died'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing when the payload has no coordinates', async () => {
    await handleBackgroundLocationUpdate({ coords: { latitude: undefined as unknown as number, longitude: 0 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never throws when the network fails (the service must keep running)', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    await expect(
      handleBackgroundLocationUpdate({ coords: { latitude: 1, longitude: 2 } }),
    ).resolves.toBeUndefined();
  });
});
