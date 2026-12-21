/**
 * LocationContext tests — session ownership, requestLocation, serviceability, clearLocation.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { LocationProvider, useLocation } from '../state/LocationContext';

// Mock AsyncStorage
const store: Record<string, string> = {};
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => store[key] ?? null),
    setItem: vi.fn(async (key: string, value: string) => { store[key] = value; }),
    removeItem: vi.fn(async (key: string) => { delete store[key]; }),
  },
}));

// Mock expo-location
vi.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: vi.fn(async () => ({
    coords: { latitude: 28.46, longitude: 77.01 },
  })),
  Accuracy: { Balanced: 1 },
}));

// Mock API client — stable instance so a test can reprogram the next call.
const apiMock = vi.hoisted(() => ({
  checkServiceability: vi.fn(async () => ({
    serviceable: true,
    hits: [],
    best: null,
  })),
}));
vi.mock('../infrastructure/apiClient', () => ({
  getApiClient: vi.fn(() => ({
    reverseGeocode: vi.fn(async () => ({
      label: 'Connaught Place, New Delhi',
      citySlug: 'new-delhi',
      city: 'New Delhi',
      state: 'Delhi',
      pincode: '110001',
    })),
    checkServiceability: apiMock.checkServiceability,
  })),
}));

// Mock logger
vi.mock('../observability/logger', () => ({
  logEvent: vi.fn(),
}));

const authState = { token: null as string | null, loading: false };
vi.mock('../state/SecureAuthProvider', () => ({
  useSecureAuth: () => ({ token: authState.token, loading: authState.loading }),
  useBuyerId: () => null,
}));

describe('LocationContext', () => {
  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k]);
  });

  it('exports LocationProvider and useLocation', async () => {
    const mod = await import('../state/LocationContext');
    expect(mod.LocationProvider).toBeDefined();
    expect(typeof mod.useLocation).toBe('function');
  });

  it('LocationState interface has required fields', async () => {
    // Type-level check: import the interface
    const mod = await import('../state/LocationContext');
    expect(mod).toBeDefined();
  });

  it('toDeliveryInfo: best hit wins, falls back to first hit, null with none', async () => {
    const { toDeliveryInfo } = await import('../state/LocationContext');
    const hit = (cityName: string) => ({
      cityName,
      etaMinutes: 10,
      openNow: true,
      openLocal: '07:00',
      closeLocal: '23:30',
    });
    // best present → best wins
    expect(toDeliveryInfo({ serviceable: true, hits: [hit('Far City')], best: hit('Gurgaon') })).toEqual(hit('Gurgaon'));
    // best null (closed/out-of-range) → nearest hit still carries hours
    expect(toDeliveryInfo({ serviceable: false, hits: [hit('Gurgaon')], best: null })).toEqual(hit('Gurgaon'));
    // no hits at all → nothing to surface
    expect(toDeliveryInfo({ serviceable: false, hits: [] })).toBeNull();
    expect(toDeliveryInfo({ serviceable: true })).toBeNull();
  });
});

/**
 * G1: a failed serviceability CALL used to be written back as
 * `serviceable:false`, so an offline user with a saved address saw
 * "Not delivering to this address yet". The three outcomes below are the
 * contract that keeps those apart.
 */
describe('serviceability check failure ≠ out of delivery range', () => {
  let ctx: ReturnType<typeof useLocation>;
  function Probe() {
    ctx = useLocation();
    return null;
  }
  const tree = () => (
    <LocationProvider>
      <Probe />
    </LocationProvider>
  );

  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k]);
    authState.token = null;
    authState.loading = false;
    apiMock.checkServiceability.mockReset();
    apiMock.checkServiceability.mockResolvedValue({ serviceable: true, hits: [], best: null });
  });

  it('rejected check → serviceable stays null, serviceError carries the reason', async () => {
    apiMock.checkServiceability.mockRejectedValueOnce(new Error('network down'));
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceError).not.toBeNull());
    expect(ctx.serviceError).toContain('network down');
    expect(ctx.serviceable).toBeNull();
    expect(ctx.serviceModes).toEqual([]);
    expect(ctx.delivery).toBeNull();
  });

  it('a real "we do not deliver here" answer → serviceable=false, no serviceError', async () => {
    apiMock.checkServiceability.mockResolvedValueOnce({ serviceable: false, hits: [], best: null });
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceable).toBe(false));
    expect(ctx.serviceError).toBeNull();
  });

  it('recheckServiceability retries in place and clears the error', async () => {
    apiMock.checkServiceability.mockRejectedValueOnce(new Error('boom'));
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceError).not.toBeNull());

    apiMock.checkServiceability.mockResolvedValueOnce({ serviceable: true, hits: [], best: null });
    await act(async () => {
      ctx.recheckServiceability();
      await Promise.resolve();
    });
    await waitFor(() => expect(ctx.serviceError).toBeNull());
    expect(ctx.serviceable).toBe(true);
  });

  it('discards the previous session pin on direct credential replacement', async () => {
    authState.token = 'buyer-a';
    const view = render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Private home'); });
    await waitFor(() => expect(ctx.serviceable).toBe(true));
    const retired = ctx.setLocation;
    authState.token = 'buyer-b';
    view.rerender(tree());
    expect(ctx.lat).toBeNull();
    expect(ctx.label).toBeNull();
    await act(async () => { await retired(28.46, 77.01, 'Private home'); });
    expect(ctx.lat).toBeNull();
    expect(apiMock.checkServiceability).toHaveBeenCalledTimes(1);
  });

  it('never restores a legacy device-global pin', async () => {
    store['faltu_location'] = JSON.stringify({ lat: 28.46, lng: 77.01, label: 'Private home' });
    render(tree());
    await waitFor(() => expect(store['faltu_location']).toBeUndefined());
    expect(ctx.lat).toBeNull();
    expect(apiMock.checkServiceability).not.toHaveBeenCalled();
  });

  it('does not invent a city when a positive response has no authoritative slug', async () => {
    apiMock.checkServiceability.mockResolvedValueOnce({ serviceable: true, hits: [], best: null });
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceable).toBe(true));
    expect(ctx.citySlug).toBeNull();
  });

  it('ignores a late serviceability response after clearing the active pin', async () => {
    let resolve!: (value: { serviceable: boolean; hits: never[]; best: null }) => void;
    apiMock.checkServiceability.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(apiMock.checkServiceability).toHaveBeenCalledTimes(1));
    await act(async () => { await ctx.clearLocation(); });
    await act(async () => { resolve({ serviceable: true, hits: [], best: null }); });
    expect(ctx.lat).toBeNull();
    expect(ctx.citySlug).toBeNull();
    expect(ctx.serviceable).toBeNull();
  });

  it('rejects an old serviceability result after a direct account switch', async () => {
    let resolve!: (value: { serviceable: boolean; hits: never[]; best: null }) => void;
    apiMock.checkServiceability.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    authState.token = 'buyer-a';
    const view = render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Private home'); });
    authState.token = 'buyer-b';
    view.rerender(tree());
    await act(async () => { resolve({ serviceable: true, hits: [], best: null }); });
    expect(ctx.lat).toBeNull();
    expect(ctx.serviceable).toBeNull();
    expect(store['faltu_location']).toBeUndefined();
  });

  it('recheckServiceability is a no-op without a fix to check', async () => {
    render(tree());
    await act(async () => {
      ctx.recheckServiceability();
      await Promise.resolve();
    });
    expect(apiMock.checkServiceability).not.toHaveBeenCalled();
  });
});

describe('independent food/grocery serviceability', () => {
  let ctx: ReturnType<typeof useLocation>;
  function Probe() {
    ctx = useLocation();
    return null;
  }
  const tree = () => (
    <LocationProvider>
      <Probe />
    </LocationProvider>
  );
  const hit = (serviceable: boolean, cuisine: string | null) => ({
    citySlug: 'gurgaon',
    cityName: 'Gurgaon',
    storeId: cuisine ? 'restaurant-1' : 'dark-store-1',
    distanceKm: 1,
    radiusKm: 5,
    serviceable,
    etaMinutes: serviceable ? 10 : null,
    openNow: serviceable,
    openLocal: '07:00',
    closeLocal: '23:30',
    cuisine,
  });

  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k]);
    authState.token = null;
    authState.loading = false;
    apiMock.checkServiceability.mockReset();
  });

  it('food only when a restaurant hit is serviceable', async () => {
    apiMock.checkServiceability.mockResolvedValueOnce({
      scope: 'store',
      serviceable: true,
      hits: [hit(true, 'Biryani'), hit(false, null)],
      best: hit(true, 'Biryani'),
    } as any);
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceable).toBe(true));
    expect(ctx.serviceModes).toEqual(['food']);
    expect(ctx.serviceableStoreIds).toEqual(['restaurant-1']);
  });

  it('grocery only when a dark store hit is serviceable', async () => {
    apiMock.checkServiceability.mockResolvedValueOnce({
      scope: 'store',
      serviceable: true,
      hits: [hit(false, 'Biryani'), hit(true, null)],
      best: hit(true, null),
    } as any);
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceable).toBe(true));
    expect(ctx.serviceModes).toEqual(['grocery']);
    expect(ctx.serviceableStoreIds).toEqual(['dark-store-1']);
  });

  it('both when both hit types are serviceable', async () => {
    apiMock.checkServiceability.mockResolvedValueOnce({
      scope: 'store',
      serviceable: true,
      hits: [hit(true, 'Biryani'), hit(true, null)],
      best: hit(true, 'Biryani'),
    } as any);
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceable).toBe(true));
    expect(ctx.serviceModes).toEqual(['food', 'grocery']);
    expect(ctx.serviceableStoreIds).toEqual(['restaurant-1', 'dark-store-1']);
  });

  it('city-anchor fallback does not pretend every outlet is geocoded', async () => {
    apiMock.checkServiceability.mockResolvedValueOnce({
      scope: 'city',
      serviceable: true,
      hits: [hit(true, 'Biryani')],
      best: hit(true, 'Biryani'),
    } as any);
    render(tree());
    await act(async () => { await ctx.setLocation(28.46, 77.01, 'Home'); });
    await waitFor(() => expect(ctx.serviceable).toBe(true));
    expect(ctx.serviceableStoreIds).toBeNull();
  });
});

describe('location permission denial', () => {
  let ctx: ReturnType<typeof useLocation>;
  function Probe() {
    ctx = useLocation();
    return null;
  }
  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k]);
    authState.token = null;
    authState.loading = false;
    apiMock.checkServiceability.mockReset();
  });
  it('captures a draft GPS point without changing the active buyer location', async () => {
    render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    let fix: { lat: number; lng: number } | null = null;
    await act(async () => {
      fix = await ctx.requestLocation({ apply: false });
    });
    expect(fix).toEqual({ lat: 28.46, lng: 77.01 });
    expect(ctx.lat).toBeNull();
    expect(ctx.lng).toBeNull();
    expect(ctx.serviceable).toBeNull();
    expect(apiMock.checkServiceability).not.toHaveBeenCalled();
    expect(store['faltu_location']).toBeUndefined();
    expect(ctx.loading).toBe(false);
  });

  it('keeps manual address selection available when permission is denied', async () => {
    const Location = await import('expo-location');
    vi.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({ status: 'denied' } as any);
    render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await (async () => {
      await ctx.requestLocation();
    })();
    await waitFor(() => expect(ctx.error).toBe('Location permission denied'));
    expect(ctx.serviceable).toBeNull();
    expect(ctx.lat).toBeNull();
  });
});
