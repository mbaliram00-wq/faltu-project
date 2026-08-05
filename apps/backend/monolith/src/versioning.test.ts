import { describe, it, expect } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import {
  apiVersionMiddleware,
  negotiateApiVersion,
  API_VERSION_REGISTRY,
  OLDEST_API_VERSION,
  CURRENT_API_VERSION,
  type ApiVersion,
} from './versioning.js';

/** Frozen registry: both versions active, none past its sunset — deterministic tests. */
const FROZEN: ApiVersion[] = [
  { version: '2026-07-01', releasedAt: '2026-07-01', deprecatedAt: '2099-01-01', sunsetAt: '2100-01-01' },
  { version: '2026-08-01', releasedAt: '2026-08-01', deprecatedAt: '2099-01-01', sunsetAt: '2100-01-01' },
];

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

function run(acceptVersion?: string, registry: ApiVersion[] = FROZEN) {
  const req = mockReq(acceptVersion);
  const res = mockRes();
  let nexted = false;
  apiVersionMiddleware(registry)(req, res as unknown as Response, (() => {
    nexted = true;
  }) as NextFunction);
  return { req, res, nexted };
}

describe('negotiateApiVersion (multi-version)', () => {
  it('omitted header → oldest active version', () => {
    const out = negotiateApiVersion(undefined, FROZEN);
    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') {
      expect(out.version).toBe('2026-07-01');
      expect(out.headers['WerOne-Version']).toBe('2026-07-01');
      expect(out.headers['WerOne-Latest-Version']).toBe('2026-08-01');
    }
  });

  it('explicit older version → ok with identity headers', () => {
    const out = negotiateApiVersion('2026-07-01', FROZEN);
    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') expect(out.version).toBe('2026-07-01');
  });

  it('explicit current version → ok', () => {
    const out = negotiateApiVersion('2026-08-01', FROZEN);
    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') expect(out.version).toBe('2026-08-01');
  });

  it('deprecated phase adds RFC 9745/8594 headers', () => {
    const deprecated: ApiVersion[] = [
      { version: '2026-07-01', releasedAt: '2026-07-01', deprecatedAt: '2020-01-01', sunsetAt: '2021-01-01' },
      { version: '2026-08-01', releasedAt: '2026-08-01', deprecatedAt: '2099-01-01', sunsetAt: '2100-01-01' },
    ];
    const out = negotiateApiVersion('2026-07-01', deprecated);
    if (out.kind === 'ok') {
      expect(out.headers['Deprecation']).toBeTruthy();
      expect(out.headers['Sunset']).toBeTruthy();
      expect(out.headers['WerOne-Deprecation-At']).toBe('2020-01-01');
    }
    const current = negotiateApiVersion('2026-08-01', deprecated);
    if (current.kind === 'ok') {
      expect(current.headers['Deprecation']).toBeUndefined();
    }
  });

  it('older than oldest → sunset with latest version hint', () => {
    const out = negotiateApiVersion('2026-04-01', FROZEN);
    expect(out).toEqual({ kind: 'sunset', latestVersion: '2026-08-01' });
  });

  it('future / malformed version → unknown', () => {
    expect(negotiateApiVersion('2099-01-01', FROZEN).kind).toBe('unknown');
    expect(negotiateApiVersion('v1', FROZEN).kind).toBe('unknown');
  });

  it('live registry: omitted → 2026-07-01, current is 2026-08-01', () => {
    expect(OLDEST_API_VERSION.version).toBe('2026-07-01');
    expect(CURRENT_API_VERSION.version).toBe('2026-08-01');
    expect(API_VERSION_REGISTRY).toHaveLength(2);
  });
});

describe('apiVersionMiddleware', () => {
  it('passes through and stamps response headers for oldest (default)', () => {
    const { res, nexted } = run();
    expect(nexted).toBe(true);
    expect(res.headers['WerOne-Version']).toBe('2026-07-01');
  });

  it('stamps negotiated version for explicit current version', () => {
    const { req, nexted } = run('2026-08-01');
    expect(nexted).toBe(true);
    expect((req as unknown as Record<string, unknown>)['apiVersion']).toBe('2026-08-01');
  });

  it('410 + version_sunset body for a sunset version', () => {
    const { res, nexted } = run('2026-04-01');
    expect(nexted).toBe(false);
    expect(res.statusCode).toBe(410);
    expect(res.body).toMatchObject({
      error: { code: 'version_sunset', details: { latestVersion: '2026-08-01' } },
    });
  });

  it('400 + unknown_version body for an unreleased version', () => {
    const { res, nexted } = run('2099-01-01');
    expect(nexted).toBe(false);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ error: { code: 'unknown_version' } });
  });
});
