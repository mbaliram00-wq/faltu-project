import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';

const BASE = 'http://localhost:3000';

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
        await fetch('http://localhost:3000/health');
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
    const res = await fetch('http://localhost:3000/healthz', {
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
});
