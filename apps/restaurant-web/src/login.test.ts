import { describe, it, expect, vi, afterEach } from 'vitest';
import { ApiError } from '@faltu/api-client';
import {
  endPartnerSession,
  refreshPartnerSession,
  registerPartner,
  requestPartnerOtp,
  verifyPartnerOtp,
} from './login.js';

const BASE = 'http://api.test';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('requestPartnerOtp', () => {
  it('rejects a bad phone before hitting the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(requestPartnerOtp(BASE, '123')).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks the server for the partner role and returns the policy', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, { ok: true, otpLength: 6, expiresIn: 300, resendAfter: 60, remainingAttempts: 5 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const policy = await requestPartnerOtp(BASE, '9876543210');
    expect(policy.otpLength).toBe(6);
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body));
    expect(body).toEqual({ phone: '+919876543210', role: 'partner' });
  });

  it('surfaces PARTNER_NOT_REGISTERED so the console can offer registration', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(404, { error: { code: 'PARTNER_NOT_REGISTERED', message: 'No restaurant' } })),
    );
    await expect(requestPartnerOtp(BASE, '9876543210')).rejects.toMatchObject({
      status: 404,
      code: 'PARTNER_NOT_REGISTERED',
    });
  });
});

describe('registerPartner', () => {
  it('posts the restaurant details with a normalized phone', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(202, { ok: true, otpLength: 6, expiresIn: 300, resendAfter: 60, remainingAttempts: 5 }));
    vi.stubGlobal('fetch', fetchMock);
    await registerPartner(BASE, {
      name: 'Asha Rao',
      phone: '9876543210',
      restaurantName: 'Truffle Kitchen',
      location: 'Koramangala',
      cuisine: 'Italian',
    });
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body));
    expect(body.phone).toBe('+919876543210');
    expect(body.restaurantName).toBe('Truffle Kitchen');
  });
});

describe('verifyPartnerOtp', () => {
  it('returns the session with the partner role and the outlets', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(200, {
          token: 'jwt',
          refreshToken: 'refresh',
          userId: 'u1',
          role: 'partner',
          storeId: 's1',
          outlets: [{ id: 's1', name: 'Truffle Kitchen' }],
        }),
      ),
    );
    const session = await verifyPartnerOtp(BASE, '9876543210', ' 123456 ');
    expect(session.role).toBe('partner');
    expect(session.outlets).toHaveLength(1);
  });
});

describe('refreshPartnerSession', () => {
  it('trades the refresh token for a new pair', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { token: 'jwt2', refreshToken: 'refresh2' }));
    vi.stubGlobal('fetch', fetchMock);
    const next = await refreshPartnerSession(BASE, 'refresh');
    expect(next.token).toBe('jwt2');
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body));
    expect(body).toEqual({ token: 'refresh' });
  });
});

describe('endPartnerSession', () => {
  it('presents the access token and drops the refresh token', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await endPartnerSession(BASE, 'jwt', 'refresh');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string; headers: Record<string, string> }];
    expect(init.headers['Authorization']).toBe('Bearer jwt');
    expect(JSON.parse(init.body)).toEqual({ token: 'refresh' });
  });

  it('swallows a failed logout (the local session is cleared anyway)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, { error: { code: 'X', message: 'boom' } })));
    await expect(endPartnerSession(BASE, 'jwt', 'refresh')).resolves.toBeUndefined();
  });
});

describe('ApiError', () => {
  it('carries the server code so the console can branch on it', () => {
    const err = new ApiError(404, 'PARTNER_NOT_REGISTERED', 'No restaurant');
    expect(err.code).toBe('PARTNER_NOT_REGISTERED');
  });
});
