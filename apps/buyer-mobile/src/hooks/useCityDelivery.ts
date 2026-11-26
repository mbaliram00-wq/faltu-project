/**
 * useCityDelivery — read-only client display of the current verified delivery
 * city's server fee. Without a verified city, fee is UNKNOWN (not Gurgaon, and
 * never free). The checkout quote is always the final payable authority.
 *
 * Async responses are scoped to the city that requested them: switching
 * addresses cannot briefly show the previous locality's price or restore a
 * stale fee after a failed request.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { CityConfig } from '@faltu/api-client';
import { getApiClient } from '../infrastructure/apiClient';
import { useAuth } from './useAuth';
import { useLocation } from '../state/LocationContext';

// Preview only: bound staleness without polling while the app is backgrounded.
const CITY_FEE_TTL_MS = 5 * 60_000;
interface CacheEntry {
  city: CityConfig;
  expiresAt: number;
  requestId: number;
}
const cache = new Map<string, CacheEntry>();
let nextRequestId = 0;

function freshCity(slug: string): CacheEntry | undefined {
  const entry = cache.get(slug);
  return entry && entry.expiresAt > Date.now() ? entry : undefined;
}

interface CitySnapshot {
  slug: string | null;
  city: CityConfig | null;
  loading: boolean;
  expiresAt?: number;
}

export interface CityDelivery {
  /** Null while the city is unknown, unavailable or not loaded. */
  city: CityConfig | null;
  loading: boolean;
}

export function useCityDelivery(): CityDelivery {
  const { citySlug, serviceable } = useLocation();
  const { token } = useAuth();
  // A stale slug may survive a failed or out-of-zone serviceability check.
  // Only a positively verified location may drive a fee preview.
  const slug = serviceable === true ? (citySlug?.trim() || null) : null;
  const [snapshot, setSnapshot] = useState<CitySnapshot>(() => {
    const hit = slug ? freshCity(slug) : undefined;
    return { slug, city: hit?.city ?? null, loading: !!slug && !hit, expiresAt: hit?.expiresAt };
  });
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    // Never query a legacy demo city when the user has not selected a verified
    // delivery location. The cart UI should say "Calculated at checkout".
    if (!slug) {
      setSnapshot({ slug: null, city: null, loading: false });
      return;
    }
    let live = true;
    let loading = false;
    let expiresAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expire = () => {
      if (!live || loading) return;
      setSnapshot({ slug, city: null, loading: false });
      if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') {
        setRefresh((n) => n + 1);
      }
    };
    const publish = (entry: CacheEntry) => {
      expiresAt = entry.expiresAt;
      setSnapshot({ slug, city: entry.city, loading: false, expiresAt });
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(expire, Math.max(0, expiresAt - Date.now()));
    };
    const hit = freshCity(slug);
    if (hit) {
      publish(hit);
    } else if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') {
      loading = true;
      setSnapshot({ slug, city: null, loading: true });
      const requestId = ++nextRequestId;
      getApiClient().getCity(slug)
        .then((city) => {
          if (!live) return;
          // Reject a response for a different city, even if transport succeeded.
          if (city.slug !== slug) throw new Error('City response mismatch');
          const newer = freshCity(slug);
          if (newer && newer.requestId > requestId) {
            publish(newer);
            return;
          }
          const entry = { city, expiresAt: Date.now() + CITY_FEE_TTL_MS, requestId };
          cache.set(slug, entry);
          publish(entry);
        })
        .catch(() => {
          if (live) setSnapshot({ slug, city: null, loading: false });
        })
        .finally(() => { loading = false; });
    } else {
      setSnapshot({ slug, city: null, loading: false });
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !loading && expiresAt <= Date.now()) {
        if (timer !== undefined) clearTimeout(timer);
        // AppState.currentState may lag the event on some devices.
        setSnapshot({ slug, city: null, loading: false });
        setRefresh((n) => n + 1);
      }
    });
    return () => {
      live = false;
      if (timer !== undefined) clearTimeout(timer);
      subscription.remove();
    };
    // Token changes retry failed auth; refresh revalidates an expired preview.
  }, [slug, token, refresh]);

  // Hide stale city data synchronously on render, BEFORE the effect for the new
  // address runs. Otherwise one frame could display a different city's fee.
  return {
    city: snapshot.slug === slug && (snapshot.expiresAt ?? 0) > Date.now() ? snapshot.city : null,
    loading: !!slug && (snapshot.slug !== slug || snapshot.loading),
  };
}
