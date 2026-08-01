import { describe, it, expect, beforeEach } from 'vitest';
import { incCounter, observeDuration, renderMetrics, setGauge } from './metrics.js';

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
