/**
 * Weather feed seam (DYNAMIC_PRICING.md weather_factor): rain last hour at a
 * point, read from an Open-Meteo-compatible current-weather endpoint
 * (`WEATHER_FEED_URL`). Fails open — any error/timeout/bad shape → null, and
 * callers treat null as dry (weather factor 1.0).
 */
import type { LatLng } from './location.js';

export interface WeatherReading {
  /** Rain last hour in mm. */
  rainMm: number;
}

export type WeatherProvider = (point: LatLng) => Promise<WeatherReading | null>;

const TIMEOUT_MS = 3000;

// ponytail: silent fail-open (no log) — surface feed outages when ops
// dashboards distinguish "dry" from "feed down".
export function createHttpWeatherProvider(opts: {
  /** Base URL, e.g. https://api.open-meteo.com (path + query appended). */
  baseUrl: string;
  fetchFn?: typeof fetch;
}): WeatherProvider {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = opts.baseUrl.replace(/\/$/, '');
  return async (point) => {
    try {
      const res = await fetchFn(
        `${base}/v1/forecast?latitude=${point.lat}&longitude=${point.lng}&current=rain`,
        { signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
      if (!res.ok) return null;
      const body = (await res.json()) as { current?: { rain?: unknown } };
      const rain = body.current?.rain;
      return typeof rain === 'number' && Number.isFinite(rain) && rain >= 0 ? { rainMm: rain } : null;
    } catch {
      return null;
    }
  };
}
