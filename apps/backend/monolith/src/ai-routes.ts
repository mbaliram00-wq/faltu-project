/**
 * AI surfaces for the buyer app (ECOSYSTEM_SERVICES.md :3029 + API.md §24):
 * - POST /assistant/plan — shopping-assistant plan (buyer-web "AI plan" button;
 *   consumer contract = api-client `assistantPlan`).
 * - POST /ai/suggest    — smart search: products + summary text (useAI hook).
 * - POST /ai/voice-intent — transcript → structured intent (voice search seam).
 *
 * Pattern mirrors cx-reply/fraud-advisory in server.ts: LLM_ENABLED=1 routes
 * through llmGateway (feature budgets, timeout → degraded text), else the
 * deterministic path — which IS the degraded output (keyword parse → catalog
 * search → budget filter). Never throws LLM errors into the response path:
 * every failure falls back to deterministic.
 */
import { Router, type Request, type Response } from 'express';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import {
  parseSearchIntent,
  parseShoppingList,
  intentSummary,
  normalizeLexicon,
} from '@faltu/buyer-app';

/** Minimal gateway surface — matches AiGateway.generate. */
export interface GatewayLike {
  generate(input: {
    feature: string;
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
    user?: { id?: string };
  }): Promise<{ text: string; degraded: boolean }>;
}

export interface PlanProduct {
  id: string;
  name: string;
  pricePaisa: number;
  /** Explicit vegetarian flag; null/undefined = unknown (keyword fallback). */
  veg?: boolean | null;
}

export interface PlanLine {
  productId: string;
  quantity: number;
}

export interface PlanStage {
  name: string;
  kind: 'llm' | 'deterministic';
  ms: number;
  timedOut?: boolean;
}

export interface PlanResult {
  lines: PlanLine[];
  totalPaisa: number;
  abortedStage?: string;
  stages: PlanStage[];
}

export interface AiDeps {
  gateway: GatewayLike;
  llmEnabled: boolean;
  /** Store-scoped search (catalog service `searchProducts`). */
  search: (storeId: string, opts: { q?: string; limit?: number; maxPricePaisa?: number }) => Promise<{ products: PlanProduct[] }>;
  /** Default city store when the caller sends no storeId. */
  defaultStoreId: () => Promise<string | null>;
}

const MAX_PLAN_LINES = 12;
const MAX_QTY = 99;
/** vegOnly guard: explicit veg=false excludes, veg=true includes, unknown falls
 * back to keywords (same ceiling as buyer-mobile utils/veg.ts). */
const NON_VEG_RE = /\b(chicken|mutton|fish|egg|prawn|shrimp|meat|keema|kebab|bacon|salami|meatball|pork|beef|sausage|ham)\b/i;

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function asInt(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

/** Greedy deterministic basket: rank order, qty 1, trim to budget. */
export function deterministicPlan(
  products: PlanProduct[],
  budgetPaisa: number | null,
  opts: { vegOnly?: boolean; excludeIds?: Set<string> } = {},
): { lines: PlanLine[]; totalPaisa: number } {
  const lines: PlanLine[] = [];
  let total = 0;
  for (const p of products) {
    if (lines.length >= MAX_PLAN_LINES) break;
    if (opts.excludeIds?.has(p.id)) continue;
    if (opts.vegOnly && (p.veg === false || (p.veg == null && NON_VEG_RE.test(p.name)))) continue;
    if (budgetPaisa != null && total + p.pricePaisa > budgetPaisa) continue;
    lines.push({ productId: p.id, quantity: 1 });
    total += p.pricePaisa;
  }
  return { lines, totalPaisa: total };
}

/** Validate + budget-trim LLM line proposals against retrieved products. */
export function enforcePlan(
  raw: unknown,
  products: PlanProduct[],
  budgetPaisa: number | null,
): { lines: PlanLine[]; totalPaisa: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawLines = (raw as { lines?: unknown }).lines;
  if (!Array.isArray(rawLines) || rawLines.length === 0) return null;
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: PlanLine[] = [];
  let total = 0;
  for (const entry of rawLines) {
    if (lines.length >= MAX_PLAN_LINES) break;
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as { productId?: unknown; quantity?: unknown };
    const product = byId.get(String(e.productId ?? ''));
    if (!product) continue; // hallucinated ids die here
    const qty = Math.min(MAX_QTY, Math.max(1, Math.floor(Number(e.quantity) || 1)));
    const cost = product.pricePaisa * qty;
    if (budgetPaisa != null && total + cost > budgetPaisa) continue;
    lines.push({ productId: product.id, quantity: qty });
    total += cost;
  }
  return lines.length > 0 ? { lines, totalPaisa: total } : null;
}

function deterministicVoiceIntent(transcript: string): { intent: string; params: Record<string, unknown> } {
  const normalized = normalizeLexicon(transcript);
  if (!normalized) return { intent: 'unsupported', params: { query: '' } };
  const items = parseShoppingList(transcript);
  if (items.length >= 2) return { intent: 'shopping-list', params: { items, query: normalized } };
  const parsed = parseSearchIntent(transcript);
  if (parsed.text || parsed.budgetPaisa != null || parsed.mealTime || parsed.diets.length || parsed.people != null) {
    return {
      intent: 'search',
      params: {
        query: parsed.text || normalized,
        budgetPaisa: parsed.budgetPaisa,
        mealTime: parsed.mealTime,
        diets: parsed.diets,
        people: parsed.people,
      },
    };
  }
  return { intent: 'unsupported', params: { query: normalized } };
}

const VOICE_INTENTS = new Set(['search', 'shopping-list', 'unsupported']);

export function createAiRoutes(deps: AiDeps): Router {
  const router = Router();

  /** Smart search — catalog results + a summary line (intentSummary, LLM-refined when enabled). */
  router.post(
    '/suggest',
    asyncHandler(async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const query = asString(body.query).trim();
      if (!query) throw badRequest('query required');

      const storeId =
        (typeof body.storeId === 'string' && body.storeId.trim()) || (await deps.defaultStoreId());
      const intent = parseSearchIntent(query);

      const found = storeId
        ? await deps.search(storeId, {
            q: intent.text || query,
            limit: 10,
            maxPricePaisa: intent.budgetPaisa ?? undefined,
          })
        : { products: [] };

      let text = intentSummary(intent);
      if (deps.llmEnabled) {
        try {
          const res = await deps.gateway.generate({
            feature: 'search',
            messages: [
              { role: 'system', content: 'One short line summarizing what this grocery search will show. No lists.' },
              { role: 'user', content: JSON.stringify({ query, intent, top: found.products.slice(0, 5).map((p) => p.name) }) },
            ],
          });
          if (!res.degraded && res.text.trim()) text = res.text.trim().slice(0, 200);
        } catch {
          // degraded → intentSummary stands
        }
      }

      res.json({ text, products: found.products });
    }),
  );

  /** Voice transcript → structured intent (fire-and-forget from buyer-mobile). */
  router.post(
    '/voice-intent',
    asyncHandler(async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const transcript = asString(body.transcript);
      if (!transcript.trim()) throw badRequest('transcript required');

      let result = deterministicVoiceIntent(transcript);
      if (deps.llmEnabled) {
        try {
          const out = await deps.gateway.generate({
            feature: 'voice',
            messages: [
              {
                role: 'system',
                content:
                  'Classify a shopping voice transcript. Reply ONLY JSON {"intent":"search|shopping-list|unsupported","params":{...}}. shopping-list = 2+ distinct grocery items; search = product/meal query; unsupported = neither.',
              },
              { role: 'user', content: transcript },
            ],
          });
          const parsed: unknown = JSON.parse(out.text);
          const intent = String((parsed as { intent?: unknown })?.intent ?? '');
          if (VOICE_INTENTS.has(intent)) {
            const params = (parsed as { params?: unknown })?.params;
            result = { intent, params: params && typeof params === 'object' ? (params as Record<string, unknown>) : {} };
          }
        } catch {
          // degraded text is not JSON → deterministic parse stands
        }
      }

      res.json(result);
    }),
  );

  return router;
}

/** POST /assistant/plan — consumer contract: api-client `assistantPlan`. */
export function createAssistantRoutes(deps: AiDeps): Router {
  const router = Router();

  router.post(
    '/plan',
    asyncHandler(async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const query = asString(body.query).trim();
      if (!query) throw badRequest('query required');
      const priorQuery = asString(body.priorQuery) || undefined;
      const priorLines = Array.isArray(body.priorLines)
        ? (body.priorLines as { productId?: unknown; quantity?: unknown }[])
        : [];
      const explicitBudget = asInt(body.budgetPaisa);
      const vegOnly = body.vegOnly === true;
      const stages: PlanStage[] = [];

      const t0 = Date.now();
      const intent = parseSearchIntent(query);
      stages.push({ name: 'parse', kind: 'deterministic', ms: Date.now() - t0 });

      const budgetPaisa = explicitBudget ?? intent.budgetPaisa;
      const storeId =
        (typeof body.storeId === 'string' && body.storeId.trim()) || (await deps.defaultStoreId());

      const t1 = Date.now();
      const found = storeId
        ? await deps.search(storeId, {
            q: intent.text || query,
            limit: 30,
            maxPricePaisa: budgetPaisa ?? undefined,
          })
        : { products: [] };
      stages.push({ name: 'retrieve', kind: 'deterministic', ms: Date.now() - t1 });

      let abortedStage: string | undefined;
      let plan: { lines: PlanLine[]; totalPaisa: number } | null = null;

      if (deps.llmEnabled && found.products.length > 0) {
        const t2 = Date.now();
        try {
          const out = await deps.gateway.generate({
            feature: 'assistant',
            messages: [
              {
                role: 'system',
                content:
                  'You build a shopping basket from product candidates. Reply ONLY JSON {"lines":[{"productId":"...","quantity":1}]}. Respect the budget (integer paisa) and vegOnly. Use only given productIds.',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  query,
                  priorQuery,
                  priorLines: priorLines.slice(0, 20),
                  budgetPaisa,
                  vegOnly,
                  products: found.products.map((p) => ({ id: p.id, name: p.name, pricePaisa: p.pricePaisa, veg: p.veg ?? null })),
                }),
              },
            ],
          });
          stages.push({ name: 'plan', kind: 'llm', ms: Date.now() - t2, timedOut: out.degraded });
          if (out.degraded) abortedStage = 'plan';
          else plan = enforcePlan(JSON.parse(out.text), found.products, budgetPaisa);
        } catch {
          stages.push({ name: 'plan', kind: 'llm', ms: Date.now() - t2, timedOut: true });
          abortedStage = 'plan';
        }
      }

      if (!plan) {
        const t3 = Date.now();
        const exclude = new Set(
          priorLines.map((l) => String(l.productId ?? '')).filter(Boolean),
        );
        plan = deterministicPlan(found.products, budgetPaisa, { vegOnly, excludeIds: exclude });
        stages.push({ name: 'enforce', kind: 'deterministic', ms: Date.now() - t3 });
      }

      const result: PlanResult = { lines: plan.lines, totalPaisa: plan.totalPaisa, stages };
      if (abortedStage) result.abortedStage = abortedStage;
      res.json(result);
    }),
  );

  return router;
}
