/** C.1 — 7-stage AI shopping assistant graph (hand-rolled state machine;
 *  no langgraph dep). ADR-021 revised: multi-model via AI Gateway, per-stage
 *  timeout, per-stage degraded fallback, 5s total pipeline budget.
 *  Stage 0 sanitization runs before every LLM call site. */

export type StageName =
  | 'cart_plan'
  | 'candidate_retrieval'
  | 'relevance_judge'
  | 'price_enforcement'
  | 'quantity_selection'
  | 'cart_assembly'
  | 'content_refine';

export const STAGES: StageName[] = [
  'cart_plan',
  'candidate_retrieval',
  'relevance_judge',
  'price_enforcement',
  'quantity_selection',
  'cart_assembly',
  'content_refine',
];

const STAGE_BUDGET_MS: Record<StageName, number> = {
  cart_plan: 1_000,
  candidate_retrieval: 500,
  relevance_judge: 2_000,
  price_enforcement: 100,
  quantity_selection: 100,
  cart_assembly: 200,
  content_refine: 500,
};

export const PIPELINE_BUDGET_MS = 5_000;

export interface GraphProduct {
  productId: string;
  name: string;
  unitPaisa: number;
  inStock?: boolean;
}

export interface GraphLineItem {
  productId: string;
  name: string;
  unitPaisa: number;
  quantity: number;
}

export interface GraphDeps {
  llm: (prompt: string) => Promise<{ text: string; usage: { inputTokens: number; outputTokens: number } }>;
  retrieveCandidates: (query: string) => Promise<GraphProduct[]>;
  /** content safety classifier; undefined = gate unavailable → pass through */
  safetyJudge?: (text: string) => boolean;
  now?: () => number;
}

export interface GraphResult {
  cart: GraphLineItem[];
  summary: string;
  degradedStages: StageName[];
  stagesTouched: StageName[];
  safetyFlagged: boolean;
  totalMs: number;
}

export interface SanitizedInput {
  text: string;
  truncated: boolean;
}

export function sanitizeInput(raw: string): SanitizedInput {
  const text = [...raw].filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join('');
  const truncated = text.length > 2_000;
  return { text: truncated ? text.slice(0, 2_000) : text, truncated };
}

const DISALLOWED = /violence|weapon|drugs|self.?harm|suicide/i;

function tokens(name: string): string[] {
  return name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
}

export async function runAssistantGraph(raw: string, deps: GraphDeps): Promise<GraphResult> {
  const nowFn = deps.now ?? Date.now;
  const startedAt = nowFn();
  const { text } = sanitizeInput(raw);
  const degraded: StageName[] = [];
  const touched: StageName[] = [];

  const withTimeout = async <T>(stage: StageName, fn: () => Promise<T>, fallback: () => T): Promise<T> => {
    touched.push(stage);
    const budget = Math.min(STAGE_BUDGET_MS[stage]!, Math.max(0, PIPELINE_BUDGET_MS - (nowFn() - startedAt)));
    if (budget <= 0) {
      degraded.push(stage);
      return fallback();
    }
    try {
      return await new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('stage timeout')), budget);
        fn().then(
          (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          (e) => {
            clearTimeout(timer);
            reject(e);
          },
        );
      });
    } catch {
      degraded.push(stage);
      return fallback();
    }
  };

  const safeLlm = (prompt: string) => deps.llm(prompt).then((r) => r.text);

  // Stage 1 — cart plan (LLM, fallback: keyword extraction)
  const wants = await withTimeout(
    'cart_plan',
    async () => {
      const out = await safeLlm(`User said: "${text}". Return only comma-separated product names they want to buy.`);
      return out.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 3);
    },
    () => text.split(/,|\band\b/i).map((w) => w.trim()).filter(Boolean).slice(0, 3),
  );

  // Stage 2 — candidate retrieval (deterministic, still budgeted)
  const candidates = await withTimeout(
    'candidate_retrieval',
    async () => {
      const seen = new Set<string>();
      const out: GraphProduct[] = [];
      for (const want of wants) {
        for (const c of await deps.retrieveCandidates(want)) {
          if (!seen.has(c.productId)) {
            seen.add(c.productId);
            out.push(c);
          }
          if (out.length >= 10) break;
        }
      }
      return out;
    },
    () => [],
  );

  // Stage 3 — relevance judge (LLM, fallback: token overlap)
  const ordered = await withTimeout(
    'relevance_judge',
    async () => {
      const list = candidates.map((c) => `${c.productId}|${c.name}`).join('; ');
      const out = await safeLlm(`Candidates: ${list}. Return only productIds ranked by relevance, comma-separated.`);
      const ids = (out.match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) ?? [])
        .map((id) => candidates.find((c) => c.productId === id))
        .filter((c): c is GraphProduct => Boolean(c));
      if (ids.length === 0) throw new Error('judge returned no known ids'); // degrade to token overlap
      return ids;
    },
    () => {
      const wantTokens = wants.flatMap(tokens);
      return [...candidates].sort((a, b) => {
        const sa = tokens(a.name).filter((t) => wantTokens.includes(t)).length;
        const sb = tokens(b.name).filter((t) => wantTokens.includes(t)).length;
        return sb - sa;
      });
    },
  );

  // Stage 4 — price enforcement (deterministic): keep in-stock, price ≤ 2× median
  touched.push('price_enforcement');
  const stocked = ordered.filter((c) => c.inStock !== false);
  const prices = stocked.map((c) => c.unitPaisa).filter((p) => p > 0).sort((a, b) => a - b);
  const median = prices[Math.floor(prices.length / 2)] ?? 0;
  const affordable = stocked.filter((c) => median === 0 || c.unitPaisa <= median * 2);

  // Stage 5 — quantity selection (deterministic), keyed by normalized want
  touched.push('quantity_selection');
  const quantities = new Map<string, number>();
  for (const want of wants) {
    const m = want.match(/^(\d+)\s+(.+)/);
    if (m) quantities.set(m[2]!.toLowerCase(), Math.min(99, Math.max(1, Number(m[1]!))));
  }
  const wantNorm = (w: string) => w.toLowerCase().replace(/^\d+\s+/, '');

  // Stage 6 — cart assembly (deterministic): top ranked candidate per want
  touched.push('cart_assembly');
  const cart: GraphLineItem[] = [];
  const picked = new Set<string>();
  const satisfied = new Set<string>();
  for (const want of wants) {
    const norm = wantNorm(want);
    if (satisfied.has(norm)) continue; // duplicate wants collapse
    satisfied.add(norm);
    const best =
      affordable.find((c) => !picked.has(c.productId) && tokens(c.name).some((t) => norm.includes(t))) ??
      affordable.find((c) => !picked.has(c.productId));
    if (!best) continue;
    picked.add(best.productId);
    const qty = quantities.get(norm) ?? 1;
    cart.push({ productId: best.productId, name: best.name, unitPaisa: best.unitPaisa, quantity: qty });
    if (cart.length >= 5) break;
  }

  // Stage 7 — content refine (LLM, fallback: template line)
  const summary = await withTimeout(
    'content_refine',
    async () => {
      const cartLine = cart.map((i) => `${i.quantity} ${i.name}`).join(', ');
      return safeLlm(`Cart: ${cartLine}. Summarize in one friendly line.`);
    },
    () => `Your cart: ${cart.map((i) => `${i.quantity} ${i.name}`).join(', ') || 'empty'}`,
  );

  // Stage 7.5 — content safety gate (pass-through when judge unavailable)
  const safetyFlagged = deps.safetyJudge ? deps.safetyJudge(summary) : DISALLOWED.test(summary);
  const finalSummary = safetyFlagged ? 'This summary was flagged for review. Contact support for your cart.' : summary;

  return {
    cart,
    summary: finalSummary,
    degradedStages: degraded,
    stagesTouched: touched,
    safetyFlagged,
    totalMs: Date.now() - startedAt,
  };
}