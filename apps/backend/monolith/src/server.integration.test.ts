import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import http from 'node:http';

// The integration suite runs against its own monolith instance (see
// vitest.integration.ts) — never a developer's server on :3000.
const BASE = process.env['API_URL'] ?? process.env['MONOLITH_BASE_URL'] ?? 'http://localhost:3000';

async function fetchJson(path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const body = (await res.json()) as unknown;
  return { status: res.status, body };
}

describe('server integration', () => {
  beforeAll(async () => {
    for (let i = 0; i < 30; i++) {
      try {
        await fetch(`${BASE}/health`);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    throw new Error('Server did not start in 30s');
  });

  it('GET /health returns ok', async () => {
    const { status, body } = await fetchJson('/health');
    expect(status).toBe(200);
    expect(body).toHaveProperty('status', 'ok');
  });

  it('GET /healthz is a pure liveness probe', async () => {
    const { status, body } = await fetchJson('/healthz');
    expect(status).toBe(200);
    expect(body).toHaveProperty('status', 'ok');
  });

  it('GET /readyz gates on dependencies like /health', async () => {
    const { status, body } = await fetchJson('/readyz');
    expect(status).toBe(200);
    expect(body).toHaveProperty('status', 'ok');
    expect(body).toHaveProperty('checks.database', 'ok');
  });

  it('accepts X-Correlation-ID and echoes it back', async () => {
    const res = await fetch(`${BASE}/healthz`, {
      headers: { 'X-Correlation-ID': 'corr-123' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Correlation-ID')).toBe('corr-123');
  });

  it('GET /openapi.json returns OpenAPI document', async () => {
    const { status, body } = await fetchJson('/openapi.json');
    expect(status).toBe(200);
    expect(body).toHaveProperty('openapi');
    expect(body).toHaveProperty('paths');
  });

  it('GET /orders requires auth', async () => {
    const { status } = await fetchJson('/orders');
    expect(status).toBe(401);
  });

  describe('PATCH /me (profile edit)', () => {
    const userId = '11111111-1111-4111-8111-111111111111';

    async function devToken(): Promise<string> {
      const { status, body } = await fetchJson('/auth/dev-login', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      expect(status).toBe(200);
      return (body as { token: string }).token;
    }

    it('rejects unauthenticated', async () => {
      const { status } = await fetchJson('/me', { method: 'PATCH', body: JSON.stringify({ name: 'x' }) });
      expect(status).toBe(401);
    });

    it('rejects invalid email', async () => {
      const token = await devToken();
      const { status } = await fetchJson('/me', {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ email: 'not-an-email' }),
      });
      expect(status).toBe(400);
    });

    it('rejects empty body', async () => {
      const token = await devToken();
      const { status } = await fetchJson('/me', {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      expect(status).toBe(400);
    });

    it('sets and clears display name', async () => {
      const token = await devToken();
      const set = await fetchJson('/me', {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Profile Test' }),
      });
      expect(set.status).toBe(200);
      expect((set.body as { name: string }).name).toBe('Profile Test');

      const clear = await fetchJson('/me', {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: '   ' }),
      });
      expect(clear.status).toBe(200);
      expect((clear.body as { name?: string }).name).toBeUndefined();
    });

    it('does not allow profile updates to promote a buyer to admin', async () => {
      const token = await devToken();
      const update = await fetchJson('/me', {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Profile Only', role: 'admin' }),
      });

      expect(update.status).toBe(200);
      expect(update.body).toMatchObject({ role: 'buyer', name: 'Profile Only' });

      // Re-authentication proves the persistent database role was not changed.
      const spoofedLogin = await fetchJson('/auth/dev-login', {
        method: 'POST',
        body: JSON.stringify({ userId, role: 'admin' }),
      });
      expect(spoofedLogin.status).toBe(403);
      expect((spoofedLogin.body as { error?: { code?: string } }).error?.code).toBe('ROLE_MISMATCH');
    });

    it('rejects an email already owned by another account', async () => {
      const email = `taken-${Date.now()}@example.com`;
      const created = await fetchJson('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      expect(created.status).toBe(201);

      const token = await devToken();
      const dup = await fetchJson('/me', {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ email }),
      });
      expect(dup.status).toBe(409);
      expect((dup.body as { error?: { code?: string } }).error?.code).toBe('ALREADY_REGISTERED');
    });
  });

  describe('POST /payments/checkout (gateway)', () => {
    const userId = '11111111-1111-4111-8111-111111111111';

    async function devToken(): Promise<string> {
      const { status, body } = await fetchJson('/auth/dev-login', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      expect(status).toBe(200);
      return (body as { token: string }).token;
    }

    it('rejects unauthenticated', async () => {
      const { status } = await fetchJson('/payments/checkout', {
        method: 'POST',
        body: JSON.stringify({ orderId: '00000000-0000-4000-8000-000000000000' }),
      });
      expect(status).toBe(401);
    });

    it('rejects missing orderId', async () => {
      const token = await devToken();
      const { status } = await fetchJson('/payments/checkout', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      expect(status).toBe(400);
    });

    it('rejects a malformed Idempotency-Key', async () => {
      const token = await devToken();
      const { status } = await fetchJson('/payments/checkout', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'short' },
        body: JSON.stringify({ orderId: '00000000-0000-4000-8000-000000000000' }),
      });
      expect(status).toBe(400);
    });

    it('returns 404 for an unknown order', async () => {
      const token = await devToken();
      const { status } = await fetchJson('/payments/checkout', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: '00000000-0000-4000-8000-000000000000' }),
      });
      expect(status).toBe(404);
    });
  });

  describe('POST /payments/webhook (gateway)', () => {
    // Dev default from .env.example / ENV.md — production boot refuses it.
    const SECRET = 'dev-webhook-secret-change-me';
    const validBody = JSON.stringify({
      paymentId: '00000000-0000-4000-8000-000000000000',
      gatewayTxId: 'mock_tx_unknown',
    });

    it('rejects a malformed body before auth', async () => {
      const { status } = await fetchJson('/payments/webhook', {
        method: 'POST',
        body: '{not json',
      });
      expect(status).toBe(400);
    });

    it('authenticates before validating body contents (auth-first webhook)', async () => {
      const { status } = await fetchJson('/payments/webhook', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      expect(status).toBe(401);
    });

    it('rejects a missing secret', async () => {
      const { status } = await fetchJson('/payments/webhook', {
        method: 'POST',
        body: validBody,
      });
      expect(status).toBe(401);
    });

    it('rejects a wrong secret', async () => {
      const { status } = await fetchJson('/payments/webhook', {
        method: 'POST',
        headers: { 'x-webhook-secret': 'wrong-secret' },
        body: validBody,
      });
      expect(status).toBe(401);
    });

    it('returns 404 for an unknown payment with a valid secret', async () => {
      const { status } = await fetchJson('/payments/webhook', {
        method: 'POST',
        headers: { 'x-webhook-secret': SECRET },
        body: validBody,
      });
      expect(status).toBe(404);
    });
  });

  describe('GET /payments (gateway)', () => {
    const buyerId = '11111111-1111-4111-8111-111111111111';
    const adminId = '99999999-9999-4999-8999-999999999999';

    async function devToken(userId: string): Promise<string> {
      const { status, body } = await fetchJson('/auth/dev-login', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      expect(status).toBe(200);
      return (body as { token: string }).token;
    }

    it('rejects unauthenticated', async () => {
      const { status } = await fetchJson('/payments');
      expect(status).toBe(401);
    });

    it('forbids the buyer role', async () => {
      const token = await devToken(buyerId);
      const { status } = await fetchJson('/payments', {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(status).toBe(403);
    });

    it('allows the admin role', async () => {
      const token = await devToken(adminId);
      const { status } = await fetchJson('/payments', {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(status).toBe(200);
    });
  });
});


describe('POST /auth/logout device-token cleanup', () => {
  it('removes the caller device-token mapping and revokes its session', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const deviceToken = 'logout-integration-' + randomUUID();
    const login = await fetchJson('/auth/dev-login', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
    expect(login.status).toBe(200);
    const accessToken = (login.body as { token: string }).token;

    const registration = await fetchJson('/notifications/devices', {
      method: 'PUT',
      headers: { authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ token: deviceToken, platform: 'android' }),
    });
    expect(registration.status).toBe(200);

    const db = await import('@faltu/db');
    const registered = await db.prisma.deviceToken.findUnique({ where: { token: deviceToken } });
    expect(registered?.userId).toBe(userId);

    const logout = await fetchJson('/auth/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ deviceToken }),
    });
    expect(logout.status).toBe(200);
    expect(logout.body).toMatchObject({ ok: true });

    const removed = await db.prisma.deviceToken.findUnique({ where: { token: deviceToken } });
    expect(removed).toBeNull();

    const staleSession = await fetchJson('/auth/me', {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(staleSession.status).toBe(401);
  });
});
