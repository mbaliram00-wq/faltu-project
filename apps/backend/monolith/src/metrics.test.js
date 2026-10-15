import { describe, it, expect, beforeEach } from 'vitest';
import { incCounter, observeDuration, renderMetrics, setGauge, recordHttpRequest, httpErrorSnapshot, resetHttpErrorRing, ERROR_SAMPLE_FLOOR, ERROR_TOP_CAP, } from './metrics.js';
beforeEach(() => {
    // no public reset — render assertions just use unique metric names
});
describe('metrics registry', () => {
    it('renders counter lines with labels', () => {
        incCounter('http_requests_total', { route: '/orders', method: 'GET', status: '200' });
        incCounter('http_requests_total', { route: '/orders', method: 'GET', status: '200' });
        incCounter('http_requests_total', { route: '/orders', method: 'GET', status: '500' });
        const out = renderMetrics();
        expect(out).toContain('# TYPE http_requests_total counter');
        expect(out).toContain('http_requests_total{method="GET",route="/orders",status="200"} 2');
        expect(out).toContain('http_requests_total{method="GET",route="/orders",status="500"} 1');
    });
    it('renders histogram buckets, sum and count', () => {
        observeDuration('http_request_duration_seconds', { route: '/health', method: 'GET' }, 0.03);
        observeDuration('http_request_duration_seconds', { route: '/health', method: 'GET' }, 0.2);
        const out = renderMetrics();
        expect(out).toContain('# TYPE http_request_duration_seconds histogram');
        expect(out).toContain('http_request_duration_seconds_bucket{method="GET",route="/health",le="0.05"} 1');
        expect(out).toContain('http_request_duration_seconds_bucket{method="GET",route="/health",le="0.25"} 2');
        expect(out).toContain('http_request_duration_seconds_sum{method="GET",route="/health"} 0.23');
        expect(out).toContain('http_request_duration_seconds_count{method="GET",route="/health"} 2');
    });
    it('renders scrape-set gauges with labels', () => {
        setGauge('orders_stuck_total', { status: 'PICKING' }, 2);
        setGauge('orders_stuck_total', { status: 'IN_TRANSIT' }, 0);
        const out = renderMetrics();
        expect(out).toContain('# TYPE orders_stuck_total gauge');
        expect(out).toContain('orders_stuck_total{status="PICKING"} 2');
        expect(out).toContain('orders_stuck_total{status="IN_TRANSIT"} 0');
    });
    it('escapes quotes in label values', () => {
        incCounter('weird_metric', { route: 'a"b' });
        const out = renderMetrics();
        expect(out).toContain('weird_metric{route="a\\"b"} 1');
    });
});
describe('httpErrorSnapshot', () => {
    const T0 = 1_000_000_000_000; // fixed wall-clock base
    beforeEach(resetHttpErrorRing);
    it('returns zero ratios below the sample floor', () => {
        recordHttpRequest('/orders', 500, T0);
        const s = httpErrorSnapshot(T0);
        expect(s.total).toBe(1);
        expect(s.serverErrors).toBe(1);
        expect(s.ratio).toBeNull(); // 1/1 would be 100 % — floor blocks it
    });
    it('computes ratio once the sample floor is met', () => {
        for (let i = 0; i < ERROR_SAMPLE_FLOOR - 1; i++)
            recordHttpRequest('/health', 200, T0);
        recordHttpRequest('/orders', 500, T0);
        const s = httpErrorSnapshot(T0);
        expect(s.total).toBe(ERROR_SAMPLE_FLOOR);
        expect(s.serverErrors).toBe(1);
        expect(s.ratio).toBeCloseTo(1 / ERROR_SAMPLE_FLOOR, 3);
    });
    it('expires buckets older than the window', () => {
        // 10 errors at T0, then advance 6 minutes (past 5-minute window).
        for (let i = 0; i < 30; i++)
            recordHttpRequest('/orders', 500, T0);
        const late = T0 + 6 * 60 * 1000;
        const s = httpErrorSnapshot(late);
        expect(s.total).toBe(0);
        expect(s.ratio).toBeNull();
    });
    it('keeps buckets inside the window', () => {
        for (let i = 0; i < ERROR_SAMPLE_FLOOR; i++)
            recordHttpRequest('/orders', 200, T0);
        const s = httpErrorSnapshot(T0 + 4 * 60 * 1000); // 4 min later — still inside 5 min
        expect(s.total).toBe(ERROR_SAMPLE_FLOOR);
    });
    it('caps top routes at ERROR_TOP_CAP', () => {
        // Six distinct routes, each with 1 error, plus enough 2xx to meet the floor.
        const routes = ['/a', '/b', '/c', '/d', '/e', '/f'];
        for (const r of routes)
            recordHttpRequest(r, 500, T0);
        for (let i = 0; i < ERROR_SAMPLE_FLOOR; i++)
            recordHttpRequest('/ok', 200, T0);
        const s = httpErrorSnapshot(T0);
        expect(s.top.length).toBeLessThanOrEqual(ERROR_TOP_CAP);
    });
    it('sorts top routes worst-first', () => {
        recordHttpRequest('/orders', 500, T0);
        recordHttpRequest('/orders', 500, T0);
        recordHttpRequest('/payments', 500, T0);
        for (let i = 0; i < ERROR_SAMPLE_FLOOR; i++)
            recordHttpRequest('/ok', 200, T0);
        const s = httpErrorSnapshot(T0);
        expect(s.top[0]).toEqual({ route: '/orders', count: 2 });
        expect(s.top[1]).toEqual({ route: '/payments', count: 1 });
    });
    it('collapses empty routes into unmatched', () => {
        recordHttpRequest('', 500, T0);
        for (let i = 0; i < ERROR_SAMPLE_FLOOR; i++)
            recordHttpRequest('/ok', 200, T0);
        const s = httpErrorSnapshot(T0);
        expect(s.top.some((t) => t.route === 'unmatched')).toBe(true);
    });
    it('does not record 2xx/3xx/4xx as server errors', () => {
        recordHttpRequest('/orders', 200, T0);
        recordHttpRequest('/orders', 404, T0);
        recordHttpRequest('/orders', 301, T0);
        const s = httpErrorSnapshot(T0);
        expect(s.serverErrors).toBe(0);
    });
});
//# sourceMappingURL=metrics.test.js.map