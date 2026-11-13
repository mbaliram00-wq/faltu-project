import { describe, expect, it, vi } from 'vitest';
import { buildAdminAuditEvent, createAdminAuditMiddleware } from './admin-audit.js';

describe('buildAdminAuditEvent', () => {
  it('stores only a normalized resource family and a safe correlation ID', () => {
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

  it('represents an in-flight attempt without inventing a response status', () => {
    expect(buildAdminAuditEvent({
      method: 'POST',
      path: '/payouts/weekly',
      actorId: 'admin-1',
      responseStatus: null,
    })).toMatchObject({ outcome: 'STARTED', responseStatus: null, route: '/payouts/*' });
  });

  it('does not persist path parameters or unsafe correlation IDs', () => {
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
  it('persists a STARTED event before calling the route handler, then persists the outcome before end', async () => {
    const sequence: string[] = [];
    const write = vi.fn(async (event: { outcome: string }) => { sequence.push(event.outcome); });
    const onError = vi.fn();
    const req = {
      method: 'DELETE',
      path: '/promos/some-private-code',
      headers: { 'x-correlation-id': 'corr-1' },
      user: { sub: 'admin-1', role: 'admin' },
    };
    const res: { statusCode: number; end: ReturnType<typeof vi.fn> } = {
      statusCode: 204,
      end: vi.fn(() => { sequence.push('END'); }),
    };
    const next = vi.fn();
    const middleware = createAdminAuditMiddleware(write, onError);
    middleware(req as never, res as never, next);
    await Promise.resolve();
    await Promise.resolve();
    expect(sequence).toEqual(['STARTED']);
    expect(next).toHaveBeenCalledOnce();
    (res.end as unknown as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    expect(sequence).toEqual(['STARTED', 'SUCCESS', 'END']);
    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 'admin-1',
      method: 'DELETE',
      resourceType: 'promos',
      route: '/promos/*',
      responseStatus: 204,
    }));
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not audit reads or non-admin mutations', () => {
    const write = vi.fn();
    const onError = vi.fn();
    const middleware = createAdminAuditMiddleware(write, onError);
    const next = vi.fn();
    const res = { statusCode: 200, end: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
    middleware({ method: 'GET', path: '/admin/audit', headers: {}, user: { sub: 'a', role: 'admin' } } as never, res as never, next);
    middleware({ method: 'PATCH', path: '/stores/id', headers: {}, user: { sub: 'p', role: 'partner' } } as never, res as never, next);
    expect(write).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('does not put logout or refresh behind audit-store availability', () => {
    const write = vi.fn();
    const middleware = createAdminAuditMiddleware(write, vi.fn());
    const next = vi.fn();
    const res = { statusCode: 200, end: vi.fn(), status: vi.fn(), json: vi.fn() };
    middleware({ method: 'POST', path: '/auth/logout', headers: {}, user: { sub: 'a', role: 'admin' } } as never, res as never, next);
    middleware({ method: 'POST', path: '/auth/refresh', headers: {}, user: { sub: 'a', role: 'admin' } } as never, res as never, next);
    expect(write).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('blocks the business route when the STARTED audit write fails', async () => {
    const write = vi.fn().mockRejectedValue(new Error('db unavailable'));
    const onError = vi.fn();
    const res = {
      statusCode: 200,
      end: vi.fn(),
      status: vi.fn().mockImplementation(function (this: { statusCode: number }) {
        this.statusCode = 503;
        return this;
      }),
      json: vi.fn(),
    };
    const next = vi.fn();
    const middleware = createAdminAuditMiddleware(write, onError);
    middleware({ method: 'POST', path: '/promos', headers: {}, user: { sub: 'a', role: 'admin' } } as never, res as never, next);
    await Promise.resolve();
    await Promise.resolve();
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.objectContaining({ code: 'AUDIT_UNAVAILABLE' }),
    }));
    expect(onError).toHaveBeenCalledOnce();
  });
});
