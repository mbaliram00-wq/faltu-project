/**
 * AI Shopping Assistant (Roadmap Phase 4, ADR-021): 8-stage multi-prompt
 * state graph. Stage order: plan (LLM), retrieve (LLM), judge (LLM),
 * enforce (deterministic), guardrail (deterministic), select (deterministic),
 * merge (deterministic), refine (LLM). Deterministic stages run here; LLM
 * stages are injectable (ai-gateway seam) with deterministic fallbacks so
 * the graph always works. Per-stage timeout budgets: Plan <1s, Retrieve
 * <500ms, Judge <2s, sum <5s.
 */

export interface AssistantProduct {
  id: string;
  name: string;
  pricePaisa: number;
  category?: string | null;
  available: number;
  veg?: boolean;
}

export interface AssistantContext {
  userId: string;
  /** free-text request (LLM-plan input) */
  query: string;
  budgetPaisa: number;
  /** stock snapshot: productId → available units */
  stock: Record<string, number>;
  /** user veg preference (guardrail) */
  vegOnly?: boolean;
  /** lines from the previous turn — merge base */
  priorLines?: CartLine[];
  /** previous turn's query — echo-only, not used in computation */
  priorQuery?: string;
}

export interface CartLine {
  productId: string;
  quantity: number;
}

export interface AssistantResult {
  lines: CartLine[];
  totalPaisa: number;
  stages: { name: string; kind: 'llm' | 'deterministic'; ms: number; timedOut?: boolean }[];
  abortedStage?: string;
}

// ---------- stage seams ----------

export type LlmStage<T> = (input: T, ctx: AssistantContext) => Promise<unknown>;

export interface AssistantSeams {
  /** catalog candidate retrieval (deterministic: catalog module) */
  retrieveCandidates?: (query: string, ctx: AssistantContext) => Promise<AssistantProduct[]>;
  /** LLM: cart plan generation (fallback: category heuristic) */
  planGeneration?: LlmStage<{ query: string }>;
  /** LLM: semantic relevance judging (fallback: pass-through) */
  relevanceJudging?: LlmStage<{ candidates: AssistantProduct[] }>;
  /** LLM: content refinement of the final lines (fallback: pass-through) */
  contentRefinement?: LlmStage<{ lines: CartLine[] }>;
}

export interface StageBudget {
  planMs: number; // <1s
  retrieveMs: number; // <500ms
  judgeMs: number; // <2s
  totalMs: number; // <5s
}

export const DEFAULT_BUDGETS: StageBudget = { planMs: 1_000, retrieveMs: 500, judgeMs: 2_000, totalMs: 5_000 };

export class ShoppingAssistantGraph {
  private readonly seams: AssistantSeams;
  private readonly budgets: StageBudget;

  constructor(seams: AssistantSeams = {}, budgets: StageBudget = DEFAULT_BUDGETS) {
    this.seams = seams;
    this.budgets = budgets;
  }

  async run(ctx: AssistantContext): Promise<AssistantResult> {
    const started = Date.now();
    const stages: AssistantResult['stages'] = [];
    let abortedStage: string | undefined;

    const timed = async (name: string, kind: 'llm' | 'deterministic', budgetMs: number, fn: () => Promise<unknown>): Promise<unknown> => {
      const s = Date.now();
      // total-budget ceiling: stages past the graph's total deadline abort
      const effBudget = Math.max(0, Math.min(budgetMs, this.budgets.totalMs - (Date.now() - started)));
      try {
        const result = await Promise.race([
          fn(),
          new Promise((_, reject) => setTimeout(() => reject(new Error(`${name} timeout`)), effBudget)),
        ]);
        stages.push({ name, kind, ms: Date.now() - s });
        return result;
      } catch {
        stages.push({ name, kind, ms: Date.now() - s, timedOut: true });
        abortedStage = name;
        return undefined;
      }
    };

    // 1. Cart Plan Generation (LLM, <1s) — fallback: category heuristic
    const plan = (await timed('plan', 'llm', this.budgets.planMs, async () => {
      if (this.seams.planGeneration) {
        return this.seams.planGeneration({ query: ctx.query }, ctx);
      }
      return null; // fallback path below
    })) as { category?: string; keywords?: string[] }[] | null | undefined;

    // 2. Candidate Retrieval (<500ms)
    const candidates = (await timed('retrieve', 'llm', this.budgets.retrieveMs, async () => {
      const catalog = this.seams.retrieveCandidates
        ? await this.seams.retrieveCandidates(ctx.query, ctx)
        : [];
      const planList = plan ?? [];
      const wantedCategories = new Set(planList.map((p) => p.category ?? ''));
      const planKeywords = planList.flatMap((p) => p.keywords ?? []);
      // deterministic fallback: no LLM plan at all → derive keywords from the query itself
      const wantedKeywords =
        plan === null
          ? ctx.query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
          : planKeywords;
      const fallback = catalog.filter(
        (p) =>
          p.available > 0 &&
          (wantedCategories.size === 0 || (p.category != null && wantedCategories.has(p.category))) &&
          (wantedKeywords.length === 0 || wantedKeywords.some((k) => p.name.toLowerCase().includes(k.toLowerCase()))),
      );
      return fallback;
    })) as AssistantProduct[] | undefined;

    // 3. Semantic Relevance Judging (LLM, <2s) — fallback: pass-through
    const judged = (await timed('judge', 'llm', this.budgets.judgeMs, async () => {
      if (this.seams.relevanceJudging) {
        const out = await this.seams.relevanceJudging({ candidates: candidates ?? [] }, ctx);
        if (Array.isArray(out)) return out;
      }
      return candidates ?? [];
    })) as AssistantProduct[] | undefined;

    // 4. Price Enforcement (deterministic): candidates must carry a price
    const enforced = (await timed('enforce', 'deterministic', 500, async () =>
      (judged ?? []).filter((p) => p.pricePaisa > 0),
    )) as AssistantProduct[] | undefined;

    // 5. Veg Guardrail (deterministic): drop non-veg when user is veg-only
    const guarded = (await timed('guardrail', 'deterministic', 500, async () =>
      ctx.vegOnly ? (enforced ?? []).filter((p) => p.veg !== false) : (enforced ?? []),
    )) as AssistantProduct[] | undefined;

    // 6. Quantity Selection (deterministic): budget cap, stock cap, max 10
    const selectOut = (await timed('select', 'deterministic', 500, async () => {
      const lines: CartLine[] = [];
      let totalPaisa = 0;
      for (const p of guarded ?? []) {
        const maxByBudget = totalPaisa > 0 ? Math.floor((ctx.budgetPaisa - totalPaisa) / p.pricePaisa) : Math.floor(ctx.budgetPaisa / p.pricePaisa);
        const maxByStock = ctx.stock[p.id] ?? p.available ?? 0;
        const qty = Math.max(0, Math.min(maxByBudget, maxByStock, 10));
        if (qty <= 0) continue;
        lines.push({ productId: p.id, quantity: qty });
        totalPaisa += qty * p.pricePaisa;
      }
      return { lines, totalPaisa };
    })) as { lines: CartLine[]; totalPaisa: number } | undefined;

    // 7. Multi-turn Merge (deterministic): new lines first, prior appended;
    // dedupe by productId (sum quantities), stock-cap, then trim from the
    // end until within budget.
    const mergeOut = (await timed('merge', 'deterministic', 500, async () => {
      const qtyById = new Map<string, number>();
      const order: string[] = [];
      for (const l of [...(selectOut?.lines ?? []), ...(ctx.priorLines ?? [])]) {
        if (!qtyById.has(l.productId)) order.push(l.productId);
        qtyById.set(l.productId, (qtyById.get(l.productId) ?? 0) + l.quantity);
      }
      const prodById = new Map((judged ?? []).map((p) => [p.id, p]));
      const lines: CartLine[] = [];
      let totalPaisa = 0;
      for (const id of order) {
        const prod = prodById.get(id);
        // ponytail: prior lines for products absent this turn keep their
        // quantity (no stock info); priced 0 so budget trim still applies.
        // Unpriced trailing lines are popped during trim (see below) — they
        // are dropped from the returned plan, never kept over budget.
        const stockCap = prod != null ? (ctx.stock[id] ?? prod.available ?? 0) : Number.POSITIVE_INFINITY;
        const qty = Math.min(qtyById.get(id)!, stockCap);
        if (qty <= 0) continue;
        lines.push({ productId: id, quantity: qty });
        totalPaisa += qty * (prod?.pricePaisa ?? 0);
      }
      while (totalPaisa > ctx.budgetPaisa && lines.length > 0) {
        const last = lines[lines.length - 1]!;
        const price = prodById.get(last.productId)?.pricePaisa ?? 0;
        if (price <= 0) {
          lines.pop();
          continue;
        }
        const reduceBy = Math.min(last.quantity, Math.ceil((totalPaisa - ctx.budgetPaisa) / price));
        last.quantity -= reduceBy;
        totalPaisa -= reduceBy * price;
        if (last.quantity <= 0) lines.pop();
      }
      return { lines, totalPaisa };
    })) as { lines: CartLine[]; totalPaisa: number } | undefined;

    const lines = mergeOut?.lines ?? selectOut?.lines ?? [];
    const totalPaisa = mergeOut?.totalPaisa ?? selectOut?.totalPaisa ?? 0;

    // 8. Content Refinement (LLM, no strict budget — cosmetic)
    await timed('refine', 'llm', 1_000, async () => {
      if (this.seams.contentRefinement) {
        await this.seams.contentRefinement({ lines }, ctx);
      }
      return undefined;
    });

    const totalMs = Date.now() - started;
    if (totalMs > this.budgets.totalMs) abortedStage = abortedStage ?? 'total-budget';

    return { lines, totalPaisa, stages, abortedStage };
  }
}

export { assistantRoutes } from './routes.js';
export type { AssistantRouteDeps } from './routes.js';
