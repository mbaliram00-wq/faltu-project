import { describe, it, expect } from 'vitest';
import { createTools } from './tools.js';
import type { GatewayConfig } from './tools.js';

function fakeHttp(responses: Record<string, unknown>) {
  return async (url: string) => {
    const body = responses[url];
    if (body === undefined) {
      return new Response(JSON.stringify({ error: 'not found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

const cfg = (http: GatewayConfig['http']): GatewayConfig => ({
  baseUrl: 'http://localhost:3000',
  token: 't',
  http,
});

describe('mcp tools', () => {
  it('search_products proxies catalog search with query params', async () => {
    const calls: string[] = [];
    const http = async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ items: [{ id: 'p1', name: 'Milk' }] }), { status: 200 });
    };
    const [tool] = createTools(cfg(http));
    expect(tool?.name).toBe('search_products');
    const out = await tool!.run({ storeId: 's1', q: 'milk', limit: 5 });
    expect(calls[0]).toContain('/catalog/search');
    expect(calls[0]).toContain('storeId=s1');
    expect(calls[0]).toContain('q=milk');
    expect(calls[0]).toContain('limit=5');
    expect(out).toEqual([{ id: 'p1', name: 'Milk' }]);
  });

  it('get_product returns jsonRpcError when missing', async () => {
    const [search, tool] = createTools(
      cfg(
        fakeHttp({
          'http://localhost:3000/catalog/search?storeId=s1&productId=nope': { items: [] },
        }),
      ),
    );
    expect(search?.name).toBe('search_products');
    const out = await tool!.run({ storeId: 's1', productId: 'nope' });
    expect(out).toMatchObject({ isError: true });
  });

  it('get_order_status returns order fields', async () => {
    const [ , , tool] = createTools(
      cfg(
        fakeHttp({
          'http://localhost:3000/orders/o1': {
            id: 'o1',
            status: 'IN_TRANSIT',
            totalPaisa: 1000,
            items: [{ productId: 'p1', quantity: 2 }],
          },
        }),
      ),
    );
    const out = await tool!.run({ orderId: 'o1' });
    expect(out).toEqual({
      orderId: 'o1',
      status: 'IN_TRANSIT',
      totalPaisa: 1000,
      items: [{ productId: 'p1', quantity: 2 }],
    });
  });

  it('tools carry inputSchema and description', async () => {
    const tools = createTools(cfg(fakeHttp({})));
    expect(tools.length).toBe(3);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.description.length).toBeGreaterThan(10);
    }
  });
});
