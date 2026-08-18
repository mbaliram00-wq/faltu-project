import { describe, it, expect } from 'vitest';
import { handleJsonRpc, createMcpSession, MCP_VERSION } from './mcp-rpc.js';
import type { AgentImpls } from './consumer-tools.js';

const impls: AgentImpls = {
  search: async (q) => [{ productId: 'p1', name: q, unitPaisa: 100 }],
  createCart: async (storeId) => ({ cartId: 'cart-1', storeId, items: [] }),
  addLineItem: async (cartId, productId, quantity) => ({ cartId, productId, quantity }),
  calculateTotals: async (cartId) => ({ cartId, totalPaisa: 575 }),
  authorizePayment: async (cartId) => ({ paymentId: 'pay-1', cartId, authorized: true }),
  completeCheckout: async (cartId, paymentId) => ({ orderId: 'ord-1', cartId, paymentId }),
  reorderFromHistory: async () => ({ orderId: 'ord-9', reason: 'most recent successful order' }),
  parseVoice: async () => ({ intent: 'reorder', items: ['milk'] }),
};

const session = () => createMcpSession({ tier: 'authenticated', impls });

describe('C.4 — MCP JSON-RPC surface (Streamable-HTTP envelope, headless)', () => {
  it('initialize handshake returns protocol version + capabilities', async () => {
    const res = await handleJsonRpc(session(), { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect((res!.result as Record<string, unknown>).protocolVersion).toBe(MCP_VERSION);
    expect((res!.result as { capabilities: { tools: unknown } }).capabilities.tools).toBe(true);
  });

  it('tools/list exposes the six commerce tools', async () => {
    const res = await handleJsonRpc(session(), { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    expect((res!.result as { tools: { name: string }[] }).tools.map((t: { name: string }) => t.name).sort()).toEqual([
      'add_line_item', 'authorize_payment', 'calculate_totals', 'complete_checkout', 'create_cart',
      'reorder_from_history', 'search_products', 'voice_order',
    ]);
  });

  it('tools/call dispatches and wraps result', async () => {
    const res = await handleJsonRpc(session(), {
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'search_products', arguments: { query: 'milk' } },
    });
    expect((res!.result as { content: { text: string }[] }).content[0]!.text).toContain('milk');
  });

  it('unknown method → -32601, bad params → -32602', async () => {
    expect((await handleJsonRpc(session(), { jsonrpc: '2.0', id: 4, method: 'nope', params: {} }))?.error?.code).toBe(-32601);
    expect((await handleJsonRpc(session(), { jsonrpc: '2.0', id: 5, method: 'tools/call', params: {} }))?.error?.code).toBe(-32602);
  });

  it('rate-limited agent surfaces the agent error code in rpc error data', async () => {
    const anon = createMcpSession({ tier: 'anonymous', impls });
    for (let i = 0; i < 10; i++) {
      await handleJsonRpc(anon, { jsonrpc: '2.0', id: i, method: 'tools/call', params: { name: 'search_products', arguments: { query: 'x' } } });
    }
    const over = await handleJsonRpc(anon, { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'search_products', arguments: { query: 'y' } } });
    expect(over!.error?.code).toBe(-32000);
    expect((over!.error as { data: { code: string } }).data.code).toBe('RATE_LIMITED');
  });
});
describe('C.4 — protocol compliance edges', () => {
  it('inputSchema is real JSON Schema (maxLength/minimum/root required)', async () => {
    const res = await handleJsonRpc(session(), { jsonrpc: '2.0', id: 7, method: 'tools/list', params: {} });
    const addLine = (res!.result as { tools: { name: string; inputSchema: { properties: Record<string, unknown>; required?: string[] } }[] }).tools.find((t: { name: string }) => t.name === 'add_line_item');
    expect(addLine!.inputSchema.properties.quantity).toEqual({ type: 'integer', minimum: 1, maximum: 99 });
    expect(addLine!.inputSchema.properties.cartId).toEqual({ type: 'string', maxLength: 64 });
    expect(addLine!.inputSchema.required).toContain('cartId');
  });

  it('notification (no id) gets no response', async () => {
    const res = await handleJsonRpc(session(), { jsonrpc: '2.0', method: 'tools/call', params: { name: 'search_products', arguments: { query: 'x' } } });
    expect(res).toBeUndefined();
  });

  it('prototype-key tool names are rejected, not dispatched', async () => {
    const res = await handleJsonRpc(session(), { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'constructor', arguments: {} } });
    expect(res?.error?.code).toBe(-32602);
  });
});
