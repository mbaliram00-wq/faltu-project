/**
 * Route-order regression: GET /:storeId/reconcile must be registered before the
 * dynamic GET /:storeId/:productId catch-all, or "reconcile" is parsed as a
 * productId and the request fails VALIDATION_ERROR before the real handler.
 */
import { afterAll, describe, expect, it } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';
import { createInventoryRoutes } from './routes.js';

const storeId = crypto.randomUUID();

let actingRole = 'admin';

function mount() {
  const app: Express = express();
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>).user = { sub: `${actingRole}-1`, role: actingRole, storeId } as never;
    next();
  });
  app.use('/inventory', createInventoryRoutes({}) as never);
  const server: Server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { server, base };
}

describe('inventory route order', () => {
  const ctx = mount();

  afterAll(() => {
    ctx.server.close();
  });

  it('GET /inventory/:storeId/reconcile is not shadowed by /:storeId/:productId', async () => {
    const res = await fetch(`${ctx.base}/inventory/${storeId}/reconcile`);
    const text = await res.text();
    let body: { error?: { code: string; details?: { path: string }[] } } | undefined;
    try { body = JSON.parse(text) as { error?: { code: string; details?: { path: string }[] } }; } catch { body = undefined; }
    const phantomProductValidation = res.status === 400
      && body?.error?.code === 'VALIDATION_ERROR'
      && (body.error.details ?? []).some((d: { path: string }) => d.path === 'productId');
    expect(phantomProductValidation).toBe(false);
  });

  it('GET /inventory/:storeId/:productId still rejects a non-UUID productId', async () => {
    const res = await fetch(`${ctx.base}/inventory/${storeId}/not-a-uuid`);
    expect(res.status).toBe(400);
  });
});
