import { describe, it, expect, vi } from 'vitest';
import { createHttpWeatherProvider } from './weather.js';
function okFetch(body) {
    return vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
}
describe('createHttpWeatherProvider', () => {
    it('reads current rain from an Open-Meteo-shaped response', async () => {
        const fetchFn = okFetch({ current: { rain: 12.5 } });
        const weather = createHttpWeatherProvider({ baseUrl: 'https://api.open-meteo.com', fetchFn });
        expect(await weather({ lat: 28.46, lng: 77.03 })).toEqual({ rainMm: 12.5 });
        expect(fetchFn).toHaveBeenCalledWith('https://api.open-meteo.com/v1/forecast?latitude=28.46&longitude=77.03&current=rain', expect.objectContaining({ signal: expect.anything() }));
    });
    it('tolerates a trailing slash on the base URL', async () => {
        const fetchFn = okFetch({ current: { rain: 0 } });
        const weather = createHttpWeatherProvider({ baseUrl: 'https://api.open-meteo.com/', fetchFn });
        expect(await weather({ lat: 1, lng: 2 })).toEqual({ rainMm: 0 });
    });
    it('returns null for non-ok responses (fail open → dry)', async () => {
        const fetchFn = vi.fn(async () => new Response('nope', { status: 503 }));
        const weather = createHttpWeatherProvider({ baseUrl: 'https://wx', fetchFn });
        expect(await weather({ lat: 1, lng: 2 })).toBeNull();
    });
    it('returns null when the fetch rejects (fail open → dry)', async () => {
        const fetchFn = vi.fn(async () => {
            throw new Error('offline');
        });
        const weather = createHttpWeatherProvider({ baseUrl: 'https://wx', fetchFn });
        expect(await weather({ lat: 1, lng: 2 })).toBeNull();
    });
    it('returns null for malformed or non-numeric rain shapes', async () => {
        for (const body of [{}, { current: {} }, { current: { rain: 'heavy' } }, { current: { rain: -3 } }]) {
            const weather = createHttpWeatherProvider({ baseUrl: 'https://wx', fetchFn: okFetch(body) });
            expect(await weather({ lat: 1, lng: 2 }), JSON.stringify(body)).toBeNull();
        }
    });
});
//# sourceMappingURL=weather.test.js.map