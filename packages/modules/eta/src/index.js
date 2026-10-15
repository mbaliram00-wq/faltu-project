/**
 * ETA estimation (DELIVERY_MATCHING.md): Valhalla routing engine client with
 * haversine fallback. The dispatch offer path consumes `etaProvider` via
 * `createEtaProvider` — real road ETA when VALHALLA_URL is configured,
 * straight-line otherwise (fail-open, matching the injected-seam design).
 */
import { haversineKm } from '@faltu/utils/geo';
const DEFAULT_TIMEOUT_MS = 1500;
/**
 * Valhalla matrix API (`POST /sources_to_targets`). Returns travel time in
 * minutes. Throws on any non-2xx / parse failure — callers fail open.
 */
export async function valhallaEtaMin(from, to, opts) {
    const fetchImpl = opts.fetchImpl ?? fetch;
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetchImpl(`${opts.baseUrl.replace(/\/$/, '')}/sources_to_targets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sources: [{ lat: from.lat, lng: from.lng }],
                targets: [{ lat: to.lat, lng: to.lng }],
                costing: opts.costing ?? 'auto',
            }),
            signal: ctrl.signal,
        });
        if (!res.ok) {
            throw new Error(`valhalla ${res.status}: ${await res.text()}`);
        }
        const body = (await res.json());
        const timeSec = body.sources_to_targets?.[0]?.[0]?.time;
        if (typeof timeSec !== 'number' || !Number.isFinite(timeSec)) {
            throw new Error(`valhalla response missing time: ${JSON.stringify(body)}`);
        }
        return timeSec / 60;
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * Provider factory — road ETA via Valhalla when `valhallaUrl` is set,
 * otherwise haversine straight-line (km → minutes at city speed).
 */
export function createEtaProvider(opts) {
    const citySpeedKmh = opts.citySpeedKmh ?? 24;
    if (opts.valhallaUrl) {
        const clientOpts = {
            baseUrl: opts.valhallaUrl,
            fetchImpl: opts.fetchImpl,
            timeoutMs: opts.timeoutMs,
        };
        return async (from, to) => {
            try {
                return await valhallaEtaMin(from, to, clientOpts);
            }
            catch {
                // Fail-open: routing engine down → straight-line estimate.
                return haversineKm(from, to) / citySpeedKmh * 60;
            }
        };
    }
    return async (from, to) => (haversineKm(from, to) / citySpeedKmh) * 60;
}
//# sourceMappingURL=index.js.map