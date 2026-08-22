/**
 * Weather feed seam (DYNAMIC_PRICING.md weather_factor): rain last hour at a
 * point, read from an Open-Meteo-compatible current-weather endpoint
 * (`WEATHER_FEED_URL`). Fails open — any error/timeout/bad shape → null, and
 * callers treat null as dry (weather factor 1.0).
 */

export interface WeatherReading {
  /** Rain last hour in mm. */
  rainMm: number;
}

export type WeatherProvider = (lat: number, lng: number) => Promise<WeatherReading | null>;

export function createHttpWeatherProvider(opts: {
  /** Base URL, e.g. https://api.open-meteo.com (path + query appended). */
  baseUrl: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): WeatherProvider {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = opts.baseUrl.replace(/\/$/, '');
  return async (lat, lng) => {
    try {
      const res = await fetchFn(
        `${base}/v1/forecast?latitude=${lat}&longitude=${lng}&current=rain`,
        { signal: AbortSignal.timeout(opts.timeoutMs ?? 3000) },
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
