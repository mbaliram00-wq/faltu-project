import { describe, it, expect } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { apiVersionMiddleware, negotiateApiVersion, type ApiVersion } from './versioning.js';

const REGISTRY: ApiVersion = {
  version: '2026-07-01',
  releasedAt: '2026-07-01',
  deprecatedAt: '2099-01-01', // far future → still active in tests
  sunsetAt: '2100-01-01',
};

function mockRes() {
  const headers: Record<string, string> = {};
  const res = {
    headers,
    set: (name: string, value: string) => {
      headers[name] = value;
    },
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

function mockReq(acceptVersion?: string) {
  return { headers: acceptVersion ? { 'accept-version': acceptVersion } : {} } as Request;
}

function run(acceptVersion?: string) {
  const req = mockReq(acceptVersion);
  const res = mockRes();
  let nexted = false;
  apiVersionMiddleware(REGISTRY)(req, res as unknown as Response, (() => {
    nexted = true;
  }) as NextFunction);
  return { res, nexted };
}

describe('negotiateApiVersion', () => {
  it('omitted header → current version with identity headers', () => {
    const out = negotiateApiVersion(undefined, REGISTRY);
    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') {
      expect(out.headers['WerOne-Version']).toBe('2026-07-01');
      expect(out.headers['WerOne-Latest-Version']).toBe('2026-07-01');
      expect(out.headers['Deprecation']).toBeUndefined();
    }
  });

  it('deprecated phase adds RFC 9745/8594 headers', () => {
    const deprecated: ApiVersion = { ...REGISTRY, deprecatedAt: '2020-01-01' };
    const out = negotiateApiVersion(undefined, deprecated);
    if (out.kind === 'ok') {
      expect(out.headers['Deprecation']).toBeTruthy();
      expect(out.headers['Sunset']).toBeTruthy();
      expect(out.headers['WerOne-Deprecation-At']).toBe('2020-01-01');
    }
  });

  it('older version → sunset with latest version hint', () => {
    const out = negotiateApiVersion('2026-04-01', REGISTRY);
    expect(out).toEqual({ kind: 'sunset', latestVersion: '2026-07-01' });
  });

  it('future / malformed version → unknown', () => {
    expect(negotiateApiVersion('2099-01-01', REGISTRY).kind).toBe('unknown');
    expect(negotiateApiVersion('v1', REGISTRY).kind).toBe('unknown');
  });
});

describe('apiVersionMiddleware', () => {
  it('passes through and stamps response headers', () => {
    const { res, nexted } = run();
    expect(nexted).toBe(true);
    expect(res.headers['WerOne-Version']).toBe('2026-07-01');
  });

  it('410 + version_sunset body for a sunset version', () => {
    const { res, nexted } = run('2026-04-01');
    expect(nexted).toBe(false);
    expect(res.statusCode).toBe(410);
    expect(res.body).toMatchObject({
      error: { code: 'version_sunset', details: { latestVersion: '2026-07-01' } },
    });
  });

  it('400 + unknown_version body for an unreleased version', () => {
    const { res, nexted } = run('2099-01-01');
    expect(nexted).toBe(false);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ error: { code: 'unknown_version' } });
  });
});
