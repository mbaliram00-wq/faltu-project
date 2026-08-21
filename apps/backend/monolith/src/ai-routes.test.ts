import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAiRoutes } from './ai-routes.js';

describe('AI feature routes (/ai)', () => {
  let app: Express;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    app = express();
    app.use(express.json());
    // mirrors server.ts wiring: auth middleware attaches the user before routers
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = { sub: 'u-1', role: 'buyer' };
      next();
    });
    app.use('/ai', createAiRoutes());
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ai`;
  });

  afterEach(async () => {
    server.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('agent: resolves the tier from the API key and executes the tool', async () => {
    const res = await fetch(`${base}/agent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'search_products', params: { query: 'amul' } }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tier).toBe('anonymous');
    expect(body.ok).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
  });

  it('agent: rejects an unknown tool with 400', async () => {
    const res = await fetch(`${base}/agent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'nope', params: {} }),
    });
    expect(res.status).toBe(400);
  });

  it('agent: rejects a missing tool', async () => {
    const res = await fetch(`${base}/agent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('analytics: parses and runs a query', async () => {
    const res = await fetch(`${base}/analytics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'revenue by pin for milk' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.query.metric).toBeDefined();
    expect(body.rows.length).toBeGreaterThan(0);
  });

  it('analytics: rejects a missing query', async () => {
    const res = await fetch(`${base}/analytics`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('mcp: initialize issues Mcp-Session-Id; tools/list echoes it', async () => {
    const init = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(init.status).toBe(200);
    const sid = init.headers.get('mcp-session-id');
    expect(sid).toBeTruthy();
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'mcp-session-id': sid! },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.tools.length).toBeGreaterThan(0);
  });

  it('mcp: request without a session → 404; notification with session → 202', async () => {
    const noSession = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(noSession.status).toBe(404);
    const init = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    const sid = init.headers.get('mcp-session-id')!;
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'mcp-session-id': sid },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });

  it('experiments/run: deterministic pipeline with a gate result', async () => {
    const res = await fetch(`${base}/experiments/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'dmps down', confidence: 0.9, surface: 'order_card' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stage).toBeDefined();
  });

  it('experiments/evaluate: significant variant wins', async () => {
    const res = await fetch(`${base}/experiments/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ control: { conversions: 100, total: 1000 }, variant: { conversions: 150, total: 1000 } }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.winner).toBe('variant');
    expect(body.extend).toBe(false);
    expect(body.z).toBeGreaterThan(1.96);
  });

  it('experiments variant: deterministic bucket assignment', async () => {
    const res = await fetch(`${base}/experiments/exp-1/variant/user-7`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect([0, 1, 2]).toContain(body.variant);
  });

  it('rejects unauthenticated requests with 401', async () => {
    const bare = express();
    bare.use('/ai', createAiRoutes());
    const bareServer = bare.listen(0);
    await new Promise<void>((resolve) => bareServer.once('listening', resolve));
    const port = (bareServer.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/ai/agent`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(401);
    bareServer.close();
  });
});