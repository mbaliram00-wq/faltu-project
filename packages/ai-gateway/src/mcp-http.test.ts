import { describe, it, expect } from 'vitest';
import { createMcpSession } from './mcp-rpc.js';
import { handleMcpHttp, memMcpSessions, type McpHttpDeps } from './mcp-http.js';
import type { AgentImpls } from './consumer-tools.js';

const impls: AgentImpls = {
  search: async (query) => [{ productId: 'p-1', name: query, unitPaisa: 100 }],
  createCart: async (storeId) => ({ cartId: 'c-1', storeId, items: [] }),
  addLineItem: async (cartId, productId, quantity) => ({ cartId, productId, quantity }),
  calculateTotals: async (cartId) => ({ cartId, totalPaisa: 0 }),
  authorizePayment: async (cartId) => ({ cartId, paymentId: 'pay-1', authorized: true }),
  completeCheckout: async (cartId) => ({ cartId, paymentId: 'pay-1', orderId: 'o-1' }),
  reorderFromHistory: async (limit) => ({ orderId: 'o-1', reason: `recent (of last ${limit})` }),
  parseVoice: async (text) => ({ intent: 'fallback', items: [], utterance: text }),
};

function deps(): McpHttpDeps {
  return {
    createSession: (tier = 'anonymous') => createMcpSession({ tier: tier as 'anonymous', impls }),
    sessions: memMcpSessions(),
    newSessionId: (() => {
      let n = 0;
      return () => `sid-${++n}`;
    })(),
  };
}

describe('handleMcpHttp — Streamable HTTP (2025-03-26)', () => {
  it('initialize issues Mcp-Session-Id and returns protocolVersion', async () => {
    const d = deps();
    const out = await handleMcpHttp(d, {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    });
    expect(out.status).toBe(200);
    expect(out.sessionId).toBe('sid-1');
    expect(JSON.parse(out.body!)).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: { protocolVersion: '2025-03-26' },
    });
  });

  it('subsequent requests echo the session id through tools/list', async () => {
    const d = deps();
    const init = await handleMcpHttp(d, {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    const out = await handleMcpHttp(d, {
      method: 'POST',
      sessionId: init.sessionId,
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    expect(out.status).toBe(200);
    expect(Object.keys(JSON.parse(out.body!).result.tools ?? {})).toBeTruthy();
  });

  it('unknown or missing session id on non-initialize POST → 404', async () => {
    const d = deps();
    const missing = await handleMcpHttp(d, {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(missing.status).toBe(404);
    const unknown = await handleMcpHttp(d, {
      method: 'POST',
      sessionId: 'nope',
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(unknown.status).toBe(404);
  });

  it('notification with valid session → 202 no body; without → 404', async () => {
    const d = deps();
    const init = await handleMcpHttp(d, {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    const ok = await handleMcpHttp(d, {
      method: 'POST',
      sessionId: init.sessionId,
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    expect(ok.status).toBe(202);
    expect(ok.body).toBeUndefined();
    const bad = await handleMcpHttp(d, {
      method: 'POST',
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    expect(bad.status).toBe(404);
  });

  it('DELETE terminates the session; later use → 404; unknown → 404', async () => {
    const d = deps();
    const init = await handleMcpHttp(d, {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    const del = await handleMcpHttp(d, { method: 'DELETE', sessionId: init.sessionId });
    expect(del.status).toBe(204);
    const gone = await handleMcpHttp(d, {
      method: 'POST',
      sessionId: init.sessionId,
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    expect(gone.status).toBe(404);
    expect((await handleMcpHttp(d, { method: 'DELETE', sessionId: 'zzz' })).status).toBe(404);
  });

  it('GET → 405 (no server-push stream)', async () => {
    const out = await handleMcpHttp(deps(), { method: 'GET', sessionId: 'any' });
    expect(out.status).toBe(405);
  });

  it('Accept: text/event-stream responds with an SSE message frame', async () => {
    const d = deps();
    const out = await handleMcpHttp(d, {
      method: 'POST',
      accept: 'application/json, text/event-stream',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    expect(out.contentType).toBe('text/event-stream');
    expect(out.body).toContain('event: message');
    expect(out.body).toContain('"protocolVersion"');
    expect(out.body!.endsWith('\n\n')).toBe(true);
  });

  it('malformed body → 400 with JSON-RPC error envelope', async () => {
    const d = deps();
    for (const body of ['nope', 42, {}, { jsonrpc: '2.0', id: 1 }]) {
      const out = await handleMcpHttp(d, { method: 'POST', body });
      expect(out.status).toBe(400);
      expect(JSON.parse(out.body!).error.code).toBe(-32600);
    }
  });

  it('tools/call flows through a live session', async () => {
    const d = deps();
    const init = await handleMcpHttp(d, {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    const out = await handleMcpHttp(d, {
      method: 'POST',
      sessionId: init.sessionId,
      accept: 'text/event-stream',
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'search_products', arguments: { query: 'salt' } },
      },
    });
    expect(out.status).toBe(200);
    expect(JSON.parse(out.body!.split('data: ')[1]!).result.content[0].text).toContain('p-1');
  });

  it('session is bound to its initializing tier; mismatch → 404', async () => {
    const d = deps();
    const init = await handleMcpHttp(d, {
      method: 'POST',
      tier: 'premium',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    const out = await handleMcpHttp(d, {
      method: 'POST',
      sessionId: init.sessionId,
      tier: 'anonymous', // lower-privilege key riding a premium session
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    expect(out.status).toBe(404);
  });
});
