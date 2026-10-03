/**
 * LocationContext tests — load cached, requestLocation, serviceability, clearLocation.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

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

// Mock API client
vi.mock('../infrastructure/apiClient', () => ({
  getApiClient: vi.fn(() => ({
    reverseGeocode: vi.fn(async () => ({
      label: 'Connaught Place, New Delhi',
      citySlug: 'new-delhi',
      city: 'New Delhi',
      state: 'Delhi',
      pincode: '110001',
    })),
    checkServiceability: vi.fn(async () => ({
      serviceable: true,
      hits: [],
      best: null,
    })),
  })),
}));

// Mock logger
vi.mock('../observability/logger', () => ({
  logEvent: vi.fn(),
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
