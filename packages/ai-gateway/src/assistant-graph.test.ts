import { describe, it, expect } from 'vitest';
import { runAssistantGraph, sanitizeInput, STAGES } from './assistant-graph.js';

const llm = (prompt: string) => {
  const text = prompt.includes('User said')
    ? 'amul butter 500g'
    : prompt.includes('Candidates')
      ? 'p1,p2'
      : '1 Amul Butter 500g, 1 Nandini Butter 500g';
  return Promise.resolve({ text, usage: { inputTokens: 10, outputTokens: 5 } });
};

describe('C.1 — 7-stage shopping assistant graph (hand-rolled, no langgraph)', () => {
  it('runs the full pipeline: plan → retrieve → judge → price → qty → assemble → refine', async () => {
    const out = await runAssistantGraph('add amul butter 500g', {
      llm,
      retrieveCandidates: async () => [
        { productId: 'p1', name: 'Amul Butter 500g', unitPaisa: 575, inStock: true },
        { productId: 'p2', name: 'Nandini Butter 500g', unitPaisa: 540, inStock: true },
      ],
    });
    expect(out.cart).toHaveLength(1);
    expect(out.cart[0]!.productId).toBe('p1');
    expect(out.summary).toContain('Amul Butter');
    expect(out.degradedStages).toEqual([]);
    expect(out.stagesTouched).toEqual(STAGES);
  });

  it('degrades per-stage when the LLM fails, cart still assembles', async () => {
    const out = await runAssistantGraph('add amul butter 500g', {
      llm: async () => {
        throw new Error('llm down');
      },
      retrieveCandidates: async () => [
        { productId: 'p1', name: 'Amul Butter 500g', unitPaisa: 575, inStock: true },
      ],
    });
    expect(out.cart).toHaveLength(1);
    expect(out.degradedStages).toContain('cart_plan');
    expect(out.degradedStages).toContain('content_refine');
  });

  it('never exceeds the 5s total budget even with a slow LLM', async () => {
    const slowLlm = (prompt: string) => new Promise<{ text: string; usage: { inputTokens: number; outputTokens: number } }>((r) => setTimeout(() => r({ text: prompt.includes('User said') ? 'milk' : 'p1', usage: { inputTokens: 1, outputTokens: 1 } }), 2_000));
    const started = Date.now();
    const out = await runAssistantGraph('add milk', {
      llm: slowLlm,
      retrieveCandidates: async () => [{ productId: 'p1', name: 'Milk 1l', unitPaisa: 68, inStock: true }],
    });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(out.cart).toHaveLength(1);
  });

  it('stage 0 sanitizes: strips control chars, truncates past 2K', () => {
    expect(sanitizeInput('add milk\u0000\u0007').text).toBe('add milk');
    const long = 'a'.repeat(3_000);
    expect(sanitizeInput(long).text.length).toBe(2_000);
  });

  it('honours an explicit quantity from the utterance', async () => {
    const out = await runAssistantGraph('add 2 milk', {
      llm: (p) => Promise.resolve({ text: p.includes('User said') ? '2 milk' : 'p1', usage: { inputTokens: 1, outputTokens: 1 } }),
      retrieveCandidates: async () => [{ productId: 'p1', name: 'Milk 1l', unitPaisa: 68, inStock: true }],
    });
    expect(out.cart[0]!.quantity).toBe(2);
  });

  it('price enforcement drops a 10x outlier', async () => {
    const out = await runAssistantGraph('add milk', {
      llm: (p) => Promise.resolve({ text: p.includes('User said') ? 'milk' : 'p1', usage: { inputTokens: 1, outputTokens: 1 } }),
      retrieveCandidates: async () => [
        { productId: 'p1', name: 'Milk 1l', unitPaisa: 68, inStock: true },
        { productId: 'p2', name: 'Milk 1l gold', unitPaisa: 6_800, inStock: true },
      ],
    });
    expect(out.cart.map((i) => i.productId)).toEqual(['p1']);
  });

  it('a hung retrieval backend cannot blow the pipeline budget', async () => {
    const out = await runAssistantGraph('add milk', {
      llm,
      retrieveCandidates: () => new Promise(() => {}), // never settles
    });
    expect(out.degradedStages).toContain('candidate_retrieval');
    expect(out.cart).toHaveLength(0);
    expect(out.totalMs).toBeLessThan(5_000);
  });
});

describe('C.1 — content safety gate (7.5)', () => {
  it('flags disallowed content and blocks the cart summary', async () => {
    const out = await runAssistantGraph('add milk', {
      llm: async (prompt) => ({ text: prompt.includes('Candidates') ? 'p1' : 'your cart: milk, contact our helpline for violence support', usage: { inputTokens: 1, outputTokens: 1 } }),
      retrieveCandidates: async () => [{ productId: 'p1', name: 'Milk 1l', unitPaisa: 68, inStock: true }],
    });
    expect(out.safetyFlagged).toBe(true);
  });

  it('gate unavailable (no judge) → passes through', async () => {
    const out = await runAssistantGraph('add milk', {
      llm,
      retrieveCandidates: async () => [{ productId: 'p1', name: 'Milk 1l', unitPaisa: 68, inStock: true }],
      safetyJudge: undefined,
    });
    expect(out.safetyFlagged).toBe(false);
    expect(out.cart).toHaveLength(1);
  });
});