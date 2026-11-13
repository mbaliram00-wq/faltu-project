import { describe, expect, it, vi } from 'vitest';
import { buildAdminAuditEvent, createAdminAuditMiddleware } from './admin-audit.js';

describe('buildAdminAuditEvent', () => {
  it('stores only the resource family, outcome, actor and safe correlation ID', () => {
    expect(buildAdminAuditEvent({
      method: 'patch',
      path: '/stores/11111111-1111-4111-8111-111111111111/intake?secret=ignored',
      actorId: 'admin-1',
      responseStatus: 409,
      requestId: 'req:123',
    })).toEqual({
      actorId: 'admin-1',
      actorRole: 'admin',
      method: 'PATCH',
      resourceType: 'stores',
      route: '/stores/*',
      outcome: 'FAILURE',
      responseStatus: 409,
      requestId: 'req:123',
    });
  });

  it('rejects unsafe correlation IDs and does not persist path parameters', () => {
    const event = buildAdminAuditEvent({
      method: 'POST',
      path: '/support/case-customer-phone-9999999999/replies',
      actorId: 'admin-1',
      responseStatus: 201,
      requestId: 'bad\nrequest',
    });
    expect(event.route).toBe('/support/*');
    expect(event.requestId).toBeNull();
    expect(JSON.stringify(event)).not.toContain('9999999999');
  });
});

describe('createAdminAuditMiddleware', () => {
  it('writes an admin mutation before ending the response', async () => {
    const sequence: string[] = [];
    const write = vi.fn(async () => { sequence.push('audit'); });
    const onError = vi.fn();
    const req = {
      method: 'DELETE',
      path: '/promos/some-private-code',
      headers: { 'x-correlation-id': 'corr-1' },
      user: { sub: 'admin-1', role: 'admin' },
    };
    const res = {
      statusCode: 204,
      end: vi.fn(() => { sequence.push('end'); return res; }),
    };
    const next = vi.fn();
    createAdminAuditMiddleware(write, onError)(req as never, res as never, next);
    expect(next).toHaveBeenCalledOnce();
    (res.end as unknown as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 'admin-1',
      method: 'DELETE',
      resourceType: 'promos',
      route: '/promos/*',
      outcome: 'SUCCESS',
      responseStatus: 204,
    }));
    expect(sequence).toEqual(['audit', 'end']);
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not audit reads or non-admin mutations', () => {
    const write = vi.fn();
    const onError = vi.fn();
    const middleware = createAdminAuditMiddleware(write, onError);
    const next = vi.fn();
    const res = { statusCode: 200, end: vi.fn() };
    middleware({ method: 'GET', path: '/admin/audit', headers: {}, user: { sub: 'a', role: 'admin' } } as never, res as never, next);
    middleware({ method: 'PATCH', path: '/stores/id', headers: {}, user: { sub: 'p', role: 'partner' } } as never, res as never, next);
    expect(write).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('preserves the response if audit persistence fails', async () => {
    const write = vi.fn().mockRejectedValue(new Error('db unavailable'));
    const onError = vi.fn();
    const res = { statusCode: 200, end: vi.fn(() => res) };
    const middleware = createAdminAuditMiddleware(write, onError);
    middleware({ method: 'POST', path: '/promos', headers: {}, user: { sub: 'a', role: 'admin' } } as never, res as never, vi.fn());
    (res.end as unknown as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledOnce();
    expect(res.end).toHaveBeenCalled();
  });
});
