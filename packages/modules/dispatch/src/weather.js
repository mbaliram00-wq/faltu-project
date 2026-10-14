const TIMEOUT_MS = 3000;
// ponytail: silent fail-open (no log) — surface feed outages when ops
// dashboards distinguish "dry" from "feed down".
export function createHttpWeatherProvider(opts) {
    const fetchFn = opts.fetchFn ?? fetch;
    const base = opts.baseUrl.replace(/\/$/, '');
    return async (point) => {
        try {
            const res = await fetchFn(`${base}/v1/forecast?latitude=${point.lat}&longitude=${point.lng}&current=rain`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
            if (!res.ok)
                return null;
            const body = (await res.json());
            const rain = body.current?.rain;
            return typeof rain === 'number' && Number.isFinite(rain) && rain >= 0 ? { rainMm: rain } : null;
        }
        catch {
            return null;
        }
    };
}
//# sourceMappingURL=weather.js.map