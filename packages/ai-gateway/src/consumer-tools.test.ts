import { describe, it, expect } from 'vitest';
import {
  createConsumerAgent,
  validateParams,
  TOOL_SCHEMAS,
  resolveTier,
  type AgentImpls,
} from './consumer-tools.js';

const impls: AgentImpls = {
  search: async (q) => [{ productId: 'p1', name: q, unitPaisa: 100 }],
  createCart: async (storeId) => ({ cartId: 'cart-1', storeId, items: [] }),
  addLineItem: async (cartId, productId, quantity) => ({ cartId, productId, quantity }),
  calculateTotals: async (cartId) => ({ cartId, totalPaisa: 575 }),
  authorizePayment: async (cartId) => ({ paymentId: 'pay-1', cartId, authorized: true }),
  completeCheckout: async (cartId, paymentId) => ({ orderId: 'ord-1', cartId, paymentId }),
  reorderFromHistory: async (limit) => ({ orderId: 'ord-9', reason: 'most recent successful order' }),
  parseVoice: async (text) => ({ intent: text.includes('reorder') ? 'reorder' : 'fallback', items: [] }),
};

describe('C.4 — consumer agent gateway (MCP-style tools, headless)', () => {
  it('anonymous tier: search only, 10/min bucket', async () => {
    const agent = createConsumerAgent({ tier: 'anonymous', impls });
    const res = await agent.call({ tool: 'search_products', params: { query: 'milk' } });
    expect(res.ok).toBe(true);
    const denied = await agent.call({ tool: 'create_cart', params: { storeId: 's1' } });
    expect(denied.ok).toBe(false);
    expect(denied.code).toBe('FORBIDDEN');
  });

  it('rate limit: anonymous bucket of 10 exhausts', async () => {
    const agent = createConsumerAgent({ tier: 'anonymous', impls });
    for (let i = 0; i < 10; i++) {
      await agent.call({ tool: 'search_products', params: { query: 'x' } });
    }
    const over = await agent.call({ tool: 'search_products', params: { query: 'y' } });
    expect(over.code).toBe('RATE_LIMITED');
  });

  it('validates params per allowlist (max length, int bounds)', () => {
    expect(validateParams('search_products', { query: 'x'.repeat(201) })).toBe(false);
    expect(validateParams('add_line_item', { cartId: 'c', productId: 'p', quantity: 100 })).toBe(false);
    expect(validateParams('add_line_item', { cartId: 'c', productId: 'p', quantity: 5 })).toBe(true);
    expect(validateParams('search_products', { query: 'milk', storeId: 's1', limit: 12 })).toBe(true);
  });

  it('append-only audit trail, params hashed not stored', async () => {
    const agent = createConsumerAgent({ tier: 'authenticated', impls });
    await agent.call({ tool: 'search_products', params: { query: 'milk' } });
    const log = agent.auditLog();
    expect(log).toHaveLength(1);
    expect(log[0]!.agentTier).toBe('authenticated');
    expect(log[0]!.paramsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(log[0]!.paramsHash).not.toContain('milk');
  });

  it('degraded impls map to 503 codes, read tools unaffected', async () => {
    const broken = { ...impls, calculateTotals: async () => { throw new Error('cart down'); } };
    const agent = createConsumerAgent({ tier: 'authenticated', impls: broken });
    const totals = await agent.call({ tool: 'calculate_totals', params: { cartId: 'c1' } });
    expect(totals.code).toBe('CART_DEGRADED');
    const search = await agent.call({ tool: 'search_products', params: { query: 'milk' } });
    expect(search.ok).toBe(true);
  });
});

describe('C.4 — tier resolution + schema surface', () => {
  it('unknown key → anonymous tier', () => {
    expect(resolveTier('garbage-key')).toBe('anonymous');
  });
  it('schema covers all eight tools', () => {
    expect(Object.keys(TOOL_SCHEMAS).sort()).toEqual([
      'add_line_item', 'authorize_payment', 'calculate_totals', 'complete_checkout', 'create_cart',
      'reorder_from_history', 'search_products', 'voice_order',
    ]);
  });
});
describe('C.4 — reorder + voice tools (A.3/A.4 live consumers)', () => {
  it('reorder_from_history dispatches to the impl', async () => {
    const agent = createConsumerAgent({ tier: 'authenticated', impls });
    const out = await agent.call({ tool: 'reorder_from_history', params: { limit: 5 } });
    expect(out.ok).toBe(true);
    expect((out.data as { orderId: string }).orderId).toBe('ord-9');
  });

  it('voice_order dispatches and validates text', async () => {
    const agent = createConsumerAgent({ tier: 'authenticated', impls });
    const out = await agent.call({ tool: 'voice_order', params: { text: 'reorder my usual' } });
    expect(out.ok).toBe(true);
    expect((out.data as { intent: string }).intent).toBe('reorder');
    const missing = await agent.call({ tool: 'voice_order', params: {} });
    expect(missing.ok).toBe(false);
    expect(missing.code).toBe('PARAMETER_INVALID');
  });

  it('anonymous tier cannot reorder or voice-order', async () => {
    const agent = createConsumerAgent({ tier: 'anonymous', impls });
    expect((await agent.call({ tool: 'reorder_from_history', params: {} })).code).toBe('FORBIDDEN');
    expect((await agent.call({ tool: 'voice_order', params: { text: 'x' } })).code).toBe('FORBIDDEN');
  });
});
