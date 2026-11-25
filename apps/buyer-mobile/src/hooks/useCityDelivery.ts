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
import type { CityConfig } from '@faltu/api-client';
import { getApiClient } from '../infrastructure/apiClient';
import { useAuth } from './useAuth';
import { useLocation } from '../state/LocationContext';

const cache = new Map<string, CityConfig>();

interface CitySnapshot {
  slug: string | null;
  city: CityConfig | null;
  loading: boolean;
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
  const [snapshot, setSnapshot] = useState<CitySnapshot>(() => ({
    slug,
    city: slug ? (cache.get(slug) ?? null) : null,
    loading: !!slug && !cache.has(slug),
  }));

  useEffect(() => {
    // Never query a legacy demo city when the user has not selected a verified
    // delivery location. The cart UI should say "Calculated at checkout".
    if (!slug) {
      setSnapshot({ slug: null, city: null, loading: false });
      return;
    }
    const hit = cache.get(slug);
    if (hit) {
      setSnapshot({ slug, city: hit, loading: false });
      return;
    }

    let live = true;
    setSnapshot({ slug, city: null, loading: true });
    getApiClient()
      .getCity(slug)
      .then((city) => {
        // An abandoned request must not overwrite the cache used by a newer
        // address verification or a later mount, even if its city is the same.
        if (!live) return;
        cache.set(slug, city);
        setSnapshot({ slug, city, loading: false });
      })
      .catch(() => {
        // Failed lookup is unknown, not a zero-fee result and not the prior city.
        if (live) setSnapshot({ slug, city: null, loading: false });
      });
    return () => {
      live = false;
    };
    // Token changes retry a failed pre-login lookup; prices remain city-scoped.
  }, [slug, token]);

  // Hide stale city data synchronously on render, BEFORE the effect for the new
  // address runs. Otherwise one frame could display a different city's fee.
  return {
    city: snapshot.slug === slug ? snapshot.city : null,
    loading: !!slug && (snapshot.slug !== slug || snapshot.loading),
  };
}
