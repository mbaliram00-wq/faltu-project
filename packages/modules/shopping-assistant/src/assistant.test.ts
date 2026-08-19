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

  it('emits all 8 stages in order with correct kinds', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run({ ...ctx, query: 'milk and eggs for the week', budgetPaisa: 100_000 });
    expect(result.stages.map((s) => s.name)).toEqual([
      'plan',
      'retrieve',
      'judge',
      'enforce',
      'guardrail',
      'select',
      'merge',
      'refine',
    ]);
    const llmKinds = new Set(['plan', 'retrieve', 'judge', 'refine']);
    for (const s of result.stages) {
      expect(s.kind, `${s.name} kind`).toBe(llmKinds.has(s.name) ? 'llm' : 'deterministic');
    }
    expect(result.abortedStage).toBeUndefined();
  });

  it('merges prior-turn lines into the current cart with dedupe', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const turn1Ctx = { ...ctx, query: 'milk and eggs for the week', budgetPaisa: 100_000 };
    const turn1 = await graph.run(turn1Ctx);
    expect(turn1.lines.map((l) => l.productId)).toEqual(['p1', 'p2']);

    const turn2 = await graph.run({
      ...turn1Ctx,
      query: 'milk eggs and paneer',
      priorLines: turn1.lines,
      priorQuery: 'milk and eggs for the week',
      budgetPaisa: 200_000,
    });
    // new lines first (p1, p2, p4), prior lines appended and deduped:
    // p1 5+5=10 → stock cap 5; p2 2+2=4 → stock cap 2; p4 8+0=8
    expect(turn2.lines.map((l) => l.productId)).toEqual(['p1', 'p2', 'p4']);
    expect(turn2.lines.find((l) => l.productId === 'p1')!.quantity).toBe(5);
    expect(turn2.lines.find((l) => l.productId === 'p2')!.quantity).toBe(2);
    expect(turn2.lines.find((l) => l.productId === 'p4')!.quantity).toBe(8);
    expect(turn2.totalPaisa).toBe(30_000 + 16_000 + 80_000);
  });

  it('trims merged lines from the end when over budget', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run({
      ...ctx,
      query: 'milk and paneer',
      budgetPaisa: 30_000,
      priorLines: [
        { productId: 'p4', quantity: 2 },
        { productId: 'p1', quantity: 5 },
      ],
      priorQuery: 'milk and paneer',
    });
    expect(result.totalPaisa).toBeLessThanOrEqual(30_000);
    expect(result.lines).toEqual([{ productId: 'p1', quantity: 5 }]);
  });

  it('reduces a deduped line to fit budget instead of dropping it entirely', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const turn1 = await graph.run({ ...ctx, query: 'milk', budgetPaisa: 30_000 });
    expect(turn1.lines).toEqual([{ productId: 'p1', quantity: 5 }]);
    // generous stock so the dedupe sum (prior 5 + new 5 = 10) is not stock-clamped
    const turn2 = await graph.run({
      ...ctx,
      query: 'milk',
      budgetPaisa: 30_000,
      stock: { p1: 100, p2: 100, p3: 100 },
      priorQuery: 'milk',
      priorLines: turn1.lines,
    });
    // prior bug popped the whole line → []; must reduce 10 → 5 × 6_000 = 30_000
    expect(turn2.lines).toEqual([{ productId: 'p1', quantity: 5 }]);
    expect(turn2.totalPaisa).toBe(30_000);
  });

  it('keeps trimming past unpriced prior lines instead of returning over budget', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run({
      ...ctx,
      query: 'milk',
      budgetPaisa: 20_000,
      priorQuery: 'milk',
      // ghost is absent from this turn's candidates → priced 0, trails the list
      priorLines: [
        { productId: 'ghost', quantity: 10 },
        { productId: 'p1', quantity: 5 },
      ],
    });
    // p1 3+5=8 → stock cap 5 → 30_000 > 20_000; ghost priced 0 must be
    // dropped, then p1 reduced 5 → 3 × 6_000 = 18_000 ≤ 20_000
    expect(result.lines).toEqual([{ productId: 'p1', quantity: 3 }]);
    expect(result.totalPaisa).toBe(18_000);
    expect(result.totalPaisa).toBeLessThanOrEqual(20_000);
  });

  it('pops a consumed line then partially reduces the previous one', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run({
      ...ctx,
      query: 'milk and paneer',
      budgetPaisa: 25_000,
      priorQuery: 'milk and paneer',
      priorLines: [
        { productId: 'p1', quantity: 5 },
        { productId: 'p4', quantity: 1 },
      ],
    });
    // merge: p1 4+5=9 → cap 5 = 30_000, p4 1 × 10_000 = 40_000 > 25_000
    // trim: p4 fully consumed → pop (30_000 left), then p1 reduced 5 → 4 = 24_000
    expect(result.lines).toEqual([{ productId: 'p1', quantity: 4 }]);
    expect(result.totalPaisa).toBe(24_000);
  });

  it('budgeted graph stays under 5s total', async () => {
    const graph = new ShoppingAssistantGraph({ retrieveCandidates: async () => catalog });
    const result = await graph.run(ctx);
    const total = result.stages.reduce((a, s) => a + s.ms, 0);
    expect(total).toBeLessThan(5_000);
    void total;
  });

  it('aborts stages once the total budget deadline is exhausted', async () => {
    const graph = new ShoppingAssistantGraph(
      { planGeneration: async () => { await new Promise((r) => setTimeout(r, 400)); return []; } },
      { planMs: 1_000, retrieveMs: 500, judgeMs: 2_000, totalMs: 20 },
    );
    const result = await graph.run(ctx);
    expect(result.abortedStage).toBe('plan');
    expect(result.stages.reduce((a, s) => a + s.ms, 0)).toBeLessThan(100);
    expect(result.stages.every((s) => s.ms < 100)).toBe(true);
  });
});
