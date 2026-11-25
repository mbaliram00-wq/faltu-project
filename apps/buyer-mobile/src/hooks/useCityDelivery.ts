/**
 * useCityDelivery — the city's real delivery fee (GET /config/cities/:slug).
 *
 * One fetch per city per app run, cached in-module: the fee drives the cart
 * bill and the checkout "To pay" figure, and the server charges exactly this
 * base amount (surge, when active, is applied server-side at checkout).
 * Until it loads, callers keep showing "Calculated at checkout".
 */
import { useEffect, useState } from 'react';
import type { CityConfig } from '@faltu/api-client';
import { getApiClient } from '../infrastructure/apiClient';
import { useAuth } from './useAuth';
import { useLocation } from '../state/LocationContext';
import { DEFAULT_CITY_SLUG } from '../utils/deliveryFee';

const cache = new Map<string, CityConfig>();

export interface CityDelivery {
  /** null while unknown (no slug yet, fetch in flight, or request failed). */
  city: CityConfig | null;
  loading: boolean;
}

export function useCityDelivery(): CityDelivery {
  const { citySlug } = useLocation();
  const { token } = useAuth();
  const slug = citySlug ?? DEFAULT_CITY_SLUG;
  const [city, setCity] = useState<CityConfig | null>(() => cache.get(slug) ?? null);
  const [loading, setLoading] = useState(() => !cache.has(slug));

  useEffect(() => {
    const hit = cache.get(slug);
    if (hit) {
      setCity(hit);
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    getApiClient()
      .getCity(slug)
      .then((c) => {
        // An abandoned request must not overwrite the cache used by a newer
        // address verification or a later mount, even if its city is the same.
        if (!live) return;
        cache.set(slug, c);
        setCity(c);
        setLoading(false);
      })
      .catch(() => {
        // city config unavailable → fee stays unknown, never "free"
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
    // `token` in deps: the endpoint is authenticated, and screens stay mounted
    // across guest→login — without it a pre-login 401 would blank the fee
    // (and the free-delivery nudge) until the next app restart.
  }, [slug, token]);

  return { city, loading };
}
