import { describe, it, expect, vi } from 'vitest';
import { ShoppingAssistantGraph, type AssistantContext } from './index.js';

const ctx: AssistantContext = {
  userId: 'u1',
  query: 'milk and paneer for the week',
  budgetPaisa: 50_000,
  stock: { p1: 5, p2: 2, p3: 0 },
};

const catalog = [
  { id: 'p1', name: 'Milk 1L', pricePaisa: 6_000, category: 'dairy', available: 5 },
  { id: 'p2', name: 'Eggs 12', pricePaisa: 8_000, category: 'poultry', available: 2, veg: false },
  { id: 'p3', name: 'Bread', pricePaisa: 4_000, category: 'bakery', available: 0 },
  { id: 'p4', name: 'Paneer 200g', pricePaisa: 10_000, category: 'dairy', available: 8, veg: true },
];

describe('ShoppingAssistantGraph (deterministic path)', () => {
  it('builds cart within budget + stock, respects veg guardrail', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run({ ...ctx, vegOnly: true });
    // eggs (poultry, non-veg) excluded by guardrail; p3 out of stock
    expect(result.lines.map((l) => l.productId)).toEqual(['p1', 'p4']);
    expect(result.lines[0]!.quantity).toBe(5); // stock cap
    expect(result.lines[1]!.quantity).toBe(2); // budget cap: (50000-30000)/10000
    expect(result.totalPaisa).toBe(30_000 + 20_000);
    expect(result.stages.map((s) => s.name)).toContain('retrieve');
    expect(result.abortedStage).toBeUndefined();
  });

  it('deterministic fallback narrows to query tokens, not the whole catalog', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    // "milk and eggs for the week" → tokens [milk, eggs, for, the, week]:
    // only products whose name contains a query token (p1 Milk, p2 Eggs) qualify.
    const result = await graph.run({ ...ctx, query: 'milk and eggs for the week', budgetPaisa: 100_000 });
    expect(result.lines.map((l) => l.productId).sort()).toEqual(['p1', 'p2']);
  });

  it('clamps quantity to budget when stock is generous', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run({ ...ctx, stock: { p1: 100, p2: 100, p3: 100 } });
    expect(result.lines[0]!.quantity).toBe(8); // budget: floor(50000/6000)=8
    expect(result.totalPaisa).toBeLessThanOrEqual(50_000);
  });

  it('LLM plan filters candidates by category', async () => {
    const graph = new ShoppingAssistantGraph({
      retrieveCandidates: async () => catalog,
      planGeneration: async () => [{ category: 'dairy' }],
    });
    const result = await graph.run(ctx);
    expect(result.lines.map((l) => l.productId)).toEqual(['p1', 'p4']);
  });

  it('LLM judge can rescope candidates', async () => {
    const graph = new ShoppingAssistantGraph({
      retrieveCandidates: async () => catalog,
      relevanceJudging: async ({ candidates }) => [candidates[0]!],
    });
    const result = await graph.run(ctx);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]!.productId).toBe('p1');
  });

  it('slow LLM plan times out and falls back deterministically', async () => {
    const graph = new ShoppingAssistantGraph(
      {
        retrieveCandidates: async () => catalog,
        planGeneration: async () => {
          await new Promise((r) => setTimeout(r, 50));
          return [{ category: 'dairy' }];
        },
      },
      { planMs: 5, retrieveMs: 500, judgeMs: 2000, totalMs: 5000 },
    );
    const result = await graph.run(ctx);
    const planStage = result.stages.find((s) => s.name === 'plan');
    expect(planStage?.timedOut).toBe(true);
    expect(result.abortedStage).toBe('plan');
    // fallback path still produced a cart
    expect(result.lines.length).toBeGreaterThan(0);
  });

  it('budgeted graph stays under 5s total', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run(ctx);
    const total = result.stages.reduce((a, s) => a + s.ms, 0);
    expect(total).toBeLessThan(5_000);
    void total;
  });
});
