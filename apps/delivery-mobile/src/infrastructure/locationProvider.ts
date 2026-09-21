/**
 * Location hardware boundary (§50).
 *
 * The UI never talks to a location SDK directly — it talks to this interface,
 * so a Bluetooth/hardware scanner-style vendor swap, or a different GPS module,
 * changes one file. `expo-location` is imported lazily and every failure is
 * reported as a state, never thrown into the UI.
 */
import type { RiderFix } from '../lib/location';

export type PermissionOutcome = 'granted' | 'denied' | 'undetermined';

export interface LocationProvider {
  requestPermission(): Promise<PermissionOutcome>;
  /** Device location services switched on. */
  servicesEnabled(): Promise<boolean>;
  /** One fix, or a rejection the caller turns into UNAVAILABLE. */
  getFix(): Promise<RiderFix>;
}

/** Real provider. Degrades to a rejection when the module is unavailable. */
export function createExpoLocationProvider(): LocationProvider {
  const load = async () => import('expo-location');

  return {
    async requestPermission() {
      try {
        const L = await load();
        const current = await L.getForegroundPermissionsAsync();
        if (current.status === 'granted') return 'granted';
        if (current.status === 'denied' && !current.canAskAgain) return 'denied';
        const asked = await L.requestForegroundPermissionsAsync();
        if (asked.status === 'granted') return 'granted';
        return asked.status === 'denied' ? 'denied' : 'undetermined';
      } catch {
        return 'denied';
      }
    },

    async servicesEnabled() {
      try {
        const L = await load();
        return await L.hasServicesEnabledAsync();
      } catch {
        return false;
      }
    },

    async getFix() {
      const L = await load();
      const pos = await L.getCurrentPositionAsync({ accuracy: L.Accuracy.Balanced });
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        at: pos.timestamp || Date.now(),
        accuracyM: pos.coords.accuracy ?? null,
      };
    },
  };
}

/**
 * Provider used when no hardware is available (web preview, simulator without
 * location). It reports the truth — no permission, no services, no fix — rather
 * than inventing a position.
 */
export function createNullLocationProvider(): LocationProvider {
  return {
    async requestPermission() {
      return 'denied';
    },
    async servicesEnabled() {
      return false;
    },
    async getFix() {
      throw new Error('Location hardware unavailable');
    },
  };
}

/**
 * Real provider by default. Every failure inside it degrades to a state, so a
 * device or platform without a location module simply reports DENIED/DISABLED
 * rather than crashing.
 */
export function defaultLocationProvider(): LocationProvider {
  return createExpoLocationProvider();
}
