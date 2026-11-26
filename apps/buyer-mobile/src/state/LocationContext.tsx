/**
 * LocationContext — GPS acquisition, reverse geocoding, serviceability.
 * Persists last known location to AsyncStorage for instant UI on boot.
 *
 * ponytail: one provider, one hook. No separate GPS/geocode/serviceability
 * modules until the logic actually needs splitting.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiClient } from '../infrastructure/apiClient';
import { logEvent } from '../observability/logger';
import { formatGeocode } from '../utils/addressDisplay';
import { useSecureAuth } from './SecureAuthProvider';

const LOCATION_CACHE_KEY = 'faltu_location';

/** Nearest city hit — real delivery context for Food Home (ETA, hours, name). */
export interface DeliveryInfo {
  cityName: string;
  /** City SLA minutes; null when not serviceable. */
  etaMinutes: number | null;
  openNow: boolean;
  openLocal: string;
  closeLocal: string;
}

export interface LocationState {
  lat: number | null;
  lng: number | null;
  label: string | null;
  citySlug: string | null;
  /** null = not yet checked, true/false after serviceability API call.
   *  Stays null when the check itself *fails* — a network error is NOT
   *  "we don't deliver here" (see serviceError). */
  serviceable: boolean | null;
  serviceModes: ('food' | 'grocery')[];
  /** Eligible outlet IDs when the backend used per-store coverage; null in city fallback or unknown state. */
  serviceableStoreIds: string[] | null;
  /** Nearest city hit after a serviceability check; null before/without one. */
  delivery: DeliveryInfo | null;
  /** GPS permission granted but no fix yet, or fetching serviceability */
  loading: boolean;
  /** Human-readable error (permission denied, GPS off, etc.) */
  error: string | null;
  /** The serviceability *call* failed (offline, 5xx). Distinct from
   *  `serviceable === false`, which is a real "out of range" answer. */
  serviceError: string | null;
}

interface LocationContextValue extends LocationState {
  /** Request GPS permission and acquire current position; null if unavailable */
  requestLocation: (options?: { apply?: boolean; allowLastKnown?: boolean }) => Promise<{ lat: number; lng: number } | null>;
  /** Manually set location (from address picker / map) */
  setLocation: (lat: number, lng: number, label?: string) => Promise<void>;
  /** Clear persisted location */
  clearLocation: () => Promise<void>;
  /** Re-run the serviceability check for the current fix (error retry). */
  recheckServiceability: () => void;
}

const LocationCtx = createContext<LocationContextValue | null>(null);

/** Serviceability result shape (subset the delivery line reads). */
export interface ServiceabilityLike {
  serviceable: boolean;
  scope?: 'store' | 'city';
  hits?: {
    storeId?: string | null;
    serviceable?: boolean;
    cuisine?: string | null;
    cityName: string;
    etaMinutes: number | null;
    openNow: boolean;
    openLocal: string;
    closeLocal: string;
  }[];
  best?: { cityName: string; etaMinutes: number | null; openNow: boolean; openLocal: string; closeLocal: string } | null;
}

/**
 * Nearest usable hit → DeliveryInfo. `best` is null when closed/out-of-range —
 * the first hit still carries open/close hours so the UI can say
 * "Opens 07:00" instead of nothing. Pure for unit tests (no RN renderer).
 */
export function toDeliveryInfo(result: ServiceabilityLike): DeliveryInfo | null {
  const hit = result.best ?? result.hits?.[0] ?? null;
  if (!hit) return null;
  return {
    cityName: hit.cityName,
    etaMinutes: hit.etaMinutes,
    openNow: hit.openNow,
    openLocal: hit.openLocal,
    closeLocal: hit.closeLocal,
  };
}

interface PersistedLocation {
  lat: number;
  lng: number;
  label: string | null;
  citySlug: string | null;
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const { token, loading: authLoading } = useSecureAuth();
  const [state, setState] = useState<LocationState>({
    lat: null,
    lng: null,
    label: null,
    citySlug: null,
    serviceable: null,
    serviceModes: [],
    serviceableStoreIds: null,
    delivery: null,
    loading: false,
    error: null,
    serviceError: null,
  });

  // A slow cache read must never overwrite a newer user-selected location.
  const locationRevisionRef = useRef(0);
  useEffect(() => {
    let active = true;
    const bootRevision = locationRevisionRef.current;
    void AsyncStorage.getItem(LOCATION_CACHE_KEY).then((raw) => {
      if (!active || locationRevisionRef.current !== bootRevision || !raw) return;
      try {
        const cached = JSON.parse(raw) as PersistedLocation;
        if (
          !Number.isFinite(cached.lat) || cached.lat < -90 || cached.lat > 90 ||
          !Number.isFinite(cached.lng) || cached.lng < -180 || cached.lng > 180
        ) return;
        setState((s) => ({
          ...s,
          lat: cached.lat,
          lng: cached.lng,
          label: cached.label,
          citySlug: cached.citySlug,
        }));
        // Re-check serviceability with cached coords
        void checkServiceability(cached.lat, cached.lng);
      } catch { /* corrupt cache */ }
    }).catch(() => { /* cache failure never blocks manual location selection */ });
    return () => { active = false; };
  }, []);

  const checkReqRef = useRef(0);
  const checkServiceability = useCallback(async (lat: number, lng: number) => {
    const reqId = ++checkReqRef.current;
    try {
      const api = getApiClient();
      // Boundary validation is enforced by the backend; fail closed here too
      // so a bad fix never becomes a phantom "serviceable" answer.
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        if (reqId !== checkReqRef.current) return;
        setState((s) => ({
          ...s,
          serviceable: null,
          serviceModes: [],
          serviceableStoreIds: null,
          delivery: null,
          error: 'Invalid coordinates',
          serviceError: 'Invalid coordinates',
        }));
        return;
      }
      setState((s) => s.lat === lat && s.lng === lng ? { ...s, serviceable: null } : s);
      const result = await api.checkServiceability({ lat, lng });
      if (reqId !== checkReqRef.current) return;
      const citySlug = typeof result.best?.citySlug === 'string'
        ? result.best.citySlug.trim() || null
        : null;
      // Food and grocery availability are independent: a hit is food when it
      // carries a cuisine, grocery when it does not. City-only hits (no store
      // type known) stay available for both so we never hide a service the
      // backend may actually provide.
      const foodAvailable = (result.hits ?? []).some((h: any) => {
        if (!h?.serviceable) return false;
        if (h.cuisine === undefined) return true;
        return h.cuisine != null;
      });
      const groceryAvailable = (result.hits ?? []).some((h: any) => {
        if (!h?.serviceable) return false;
        if (h.cuisine === undefined) return true;
        return h.cuisine == null;
      });
      const serviceModes: ('food' | 'grocery')[] = [];
      if (foodAvailable) serviceModes.push('food');
      if (groceryAvailable) serviceModes.push('grocery');
      // Back-compat: a serviceable answer with no typed hits (city-only or
      // legacy backend) keeps both services available instead of blanking them.
      if (serviceModes.length === 0 && result.serviceable === true) {
        serviceModes.push('food', 'grocery');
      }
      const overallServiceable = serviceModes.length > 0 || result.serviceable === true;
      setState((s) => ({
        ...s,
        serviceable: overallServiceable,
        serviceModes,
        serviceableStoreIds: result.scope === 'store'
          ? [...new Set((result.hits ?? [])
              .filter((hit) => hit.serviceable && hit.storeId)
              .map((hit) => String(hit.storeId)))]
          : null,
        // The cached slug is not evidence for the newly checked pin.
        citySlug: overallServiceable ? citySlug : null,
        delivery: toDeliveryInfo(result),
        error: null,
        serviceError: null,
      }));
      logEvent('location.serviceability', {
        serviceable: result.serviceable,
        citySlug,
      });
    } catch (e) {
      if (reqId !== checkReqRef.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      // The CHECK failed — we still do not know whether we deliver here.
      // Reporting serviceable:false here made an offline user with a saved
      // address see "Not delivering to this address yet".
      setState((s) => ({
        ...s,
        serviceable: null,
        serviceModes: [],
        serviceableStoreIds: null,
        delivery: null,
        serviceError: `Service check failed: ${msg}`,
      }));
      logEvent('location.serviceability_error', { error: msg });
    }
  }, []);

  const requestLocation = useCallback(async (options: { apply?: boolean; allowLastKnown?: boolean } = {}) => {
    const apply = options.apply !== false;
    const allowLastKnown = options.allowLastKnown !== false;
    // Draft capture reads a fresh point without changing the active buyer pin.
    // It still observes the revision fence so a newer explicit selection wins.
    const requestId = apply ? ++locationRevisionRef.current : locationRevisionRef.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      let lat: number;
      let lng: number;

      // Use expo-location for React Native
      try {
        const Location = await import('expo-location');
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          if (requestId === locationRevisionRef.current) {
            setState((s) => ({ ...s, loading: false, error: 'Location permission denied' }));
          }
          return null;
        }
        // ponytail: getCurrentPositionAsync can hang indefinitely (cold GPS,
        // flaky emulator fix) — bound it; last-known fallback is optional.
        // Balanced rides the GMS fused provider, which on emulators never
        // yields a fix (GNSS stays stopped, geo fixes go unconsumed); High
        // talks to the GNSS provider directly, so fall back to it before
        // giving up — real devices benefit too when Balanced stalls.
        const bounded = (accuracy: (typeof Location.Accuracy)[keyof typeof Location.Accuracy]) =>
          Promise.race([
            Location.getCurrentPositionAsync({ accuracy }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
          ]);
        const fresh =
          (await bounded(Location.Accuracy.Balanced)) ??
          (await bounded(Location.Accuracy.High));
        const loc = fresh ?? (allowLastKnown ? await Location.getLastKnownPositionAsync() : null);
        if (!loc) {
          if (requestId === locationRevisionRef.current) {
            setState((s) => ({ ...s, loading: false, error: 'Could not get location' }));
          }
          return null;
        }
        lat = loc.coords.latitude;
        lng = loc.coords.longitude;
        if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
          if (requestId === locationRevisionRef.current) {
            setState((st) => ({ ...st, loading: false, error: 'Invalid location fix' }));
          }
          return null;
        }
      } catch {
        if (requestId === locationRevisionRef.current) {
          setState((s) => ({ ...s, loading: false, error: 'Could not get location' }));
        }
        return null;
      }

      // Device geocoder only. No backend reverse-geocode endpoint.
      // Bound it so a hung lookup cannot block the GPS fix.
      let label: string | null = null;
      try {
        const Location = await import('expo-location');
        const geo = Location as {
          reverseGeocodeAsync?: (p: { latitude: number; longitude: number }) => Promise<{ street?: string | null; name?: string | null; district?: string | null; city?: string | null; region?: string | null }[]>;
        };
        if (typeof geo.reverseGeocodeAsync === 'function') {
          const rows = await Promise.race([
            geo.reverseGeocodeAsync({ latitude: lat, longitude: lng }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
          ]);
          label = formatGeocode(rows?.[0] ?? null);
        }
      } catch {
        label = null;
      }
      // A newer GPS request, saved-address selection or clear action wins.
      if (requestId !== locationRevisionRef.current) return null;
      if (apply) {
        const citySlug = null;
        const persisted: PersistedLocation = { lat, lng, label, citySlug };
        void AsyncStorage.setItem(LOCATION_CACHE_KEY, JSON.stringify(persisted));
        setState((s) => ({
          ...s,
          lat,
          lng,
          label,
          citySlug,
          serviceable: null,
          serviceModes: [],
          serviceableStoreIds: null,
          delivery: null,
          loading: false,
          error: null,
        }));
        // Only an explicitly applied location changes serviceability context.
        void checkServiceability(lat, lng);
      } else {
        setState((s) => ({ ...s, loading: false, error: null }));
      }
      // Location telemetry must never contain raw coordinates or address text.
      logEvent('location.gps_acquired', { source: apply ? 'active' : 'draft' });
      return { lat, lng };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (requestId === locationRevisionRef.current) {
        setState((s) => ({ ...s, loading: false, error: msg }));
      }
      logEvent('location.gps_error', { error: msg });
      return null;
    }
  }, [checkServiceability]);

  const setLocation = useCallback(async (lat: number, lng: number, label?: string) => {
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setState((st) => ({ ...st, error: 'Invalid coordinates', serviceError: 'Invalid coordinates' }));
      return;
    }
    // Explicit saved/manual selection supersedes any pending GPS/cache read.
    ++locationRevisionRef.current;
    // No reverse geocoding exists, so only a caller-supplied label survives.
    const finalLabel = label ?? null;
    const citySlug = null;

    const persisted: PersistedLocation = { lat, lng, label: finalLabel, citySlug };
    void AsyncStorage.setItem(LOCATION_CACHE_KEY, JSON.stringify(persisted));

    setState((s) => ({
      ...s,
      lat,
      lng,
      label: finalLabel,
      citySlug,
      serviceable: null, // re-check
      serviceableStoreIds: null,
      serviceModes: [],
      delivery: null,
      loading: false,
      error: null,
      serviceError: null,
    }));

    void checkServiceability(lat, lng);
  }, [checkServiceability]);

  const clearLocation = useCallback(async () => {
    ++locationRevisionRef.current;
    ++checkReqRef.current; // An in-flight check must not restore a cleared pin.
    coordsRef.current = null;
    void AsyncStorage.removeItem(LOCATION_CACHE_KEY);
    setState({
      lat: null,
      lng: null,
      label: null,
      citySlug: null,
      serviceable: null,
      serviceModes: [],
      serviceableStoreIds: null,
      delivery: null,
      loading: false,
      error: null,
      serviceError: null,
    });
  }, []);

  // Logout must not leave the previous buyer's pin label on this device.
  const hadToken = useRef(false);
  useEffect(() => {
    if (token) {
      hadToken.current = true;
      return;
    }
    if (!hadToken.current || authLoading) return;
    hadToken.current = false;
    void clearLocation();
  }, [token, authLoading, clearLocation]);

  // Retry for a failed serviceability call — no-op without a fix to check.
  // Coords live in a ref mirror so the retry never fires the check from
  // inside a setState updater (StrictMode double-invokes updaters, which
  // would double-fire the network call).
  const coordsRef = useRef<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    coordsRef.current =
      state.lat != null && state.lng != null ? { lat: state.lat, lng: state.lng } : null;
  }, [state.lat, state.lng]);

  const recheckServiceability = useCallback(() => {
    const c = coordsRef.current;
    if (!c) return;
    void checkServiceability(c.lat, c.lng);
  }, [checkServiceability]);

  // Boot check often fires before SecureStore hydrates. A 401 is stored as
  // serviceError and used to sit there until the user tapped retry — even
  // after a valid session loaded. Re-run once per token arrival.
  const healedForToken = useRef<string | null>(null);
  const serviceError = state.serviceError;
  useEffect(() => {
    if (authLoading || !token || !serviceError) return;
    if (healedForToken.current === token) return;
    const c = coordsRef.current;
    if (!c) return;
    healedForToken.current = token;
    void checkServiceability(c.lat, c.lng);
  }, [token, authLoading, serviceError, checkServiceability]);

  return (
    <LocationCtx.Provider
      value={{ ...state, requestLocation, setLocation, clearLocation, recheckServiceability }}
    >
      {children}
    </LocationCtx.Provider>
  );
}

export function useLocation(): LocationContextValue {
  const ctx = useContext(LocationCtx);
  if (!ctx) throw new Error('useLocation must be used inside LocationProvider');
  return ctx;
}
