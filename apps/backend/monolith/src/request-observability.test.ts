import { describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { requestLogRoute, resolveCorrelationId } from './request-observability.js';

describe('resolveCorrelationId', () => {
  const generated = () => 'server-generated-id';

  it('keeps a bounded canonical ID and prefers it to the legacy alias', () => {
    expect(resolveCorrelationId({
      'x-correlation-id': 'corr-123:span.2',
      'x-request-id': 'legacy-123',
    }, generated)).toBe('corr-123:span.2');
  });

  it('accepts a safe legacy trace ID', () => {
    expect(resolveCorrelationId({ 'x-request-id': 'legacy_123' }, generated)).toBe('legacy_123');
  });

  it('rejects token-like URLs, newlines and malformed arrays', () => {
    expect(resolveCorrelationId({ 'x-correlation-id': 'https://example.test?token=secret' }, generated)).toBe('server-generated-id');
    expect(resolveCorrelationId({ 'x-request-id': 'ok\nAuthorization: Bearer secret' }, generated)).toBe('server-generated-id');
    expect(resolveCorrelationId({ 'x-correlation-id': ['safe', 'injected'] }, generated)).toBe('server-generated-id');
  });

  it('rejects long IDs and uses a safe legacy value when the canonical ID is invalid', () => {
    expect(resolveCorrelationId({ 'x-correlation-id': 'a'.repeat(129) }, generated)).toBe('server-generated-id');
    expect(resolveCorrelationId({
      'x-correlation-id': 'a'.repeat(129),
      'x-request-id': 'safe-fallback',
    }, generated)).toBe('safe-fallback');
  });
});

describe('requestLogRoute', () => {
  it('logs the route template, not user path segments or the query string', () => {
    const req = {
      route: { path: '/orders/:id' },
      originalUrl: '/orders/secret-order-id?lat=25.6&lng=85.1&token=secret',
    } as unknown as Request;

    expect(requestLogRoute(req)).toBe('/orders/:id');
    expect(requestLogRoute(req)).not.toContain('secret');
    expect(requestLogRoute(req)).not.toContain('lat=');
  });

  it('uses a bounded fixed label when there is no safe matched route', () => {
    expect(requestLogRoute({} as Request)).toBe('unmatched');
    expect(requestLogRoute({ route: { path: /orders/ } } as unknown as Request)).toBe('unmatched');
    expect(requestLogRoute({ route: { path: 'x'.repeat(201) } } as unknown as Request)).toBe('unmatched');
  });
});
