/**
 * Spark — partner console assistant (Zomato Spark parity).
 *
 *Grounded answers only: every reply is either deterministic prose over real
 *facts (Owner's Hub report, rating aggregate, window bestseller) or an LLM
 *paraphrase of the same facts (LLM_ENABLED=1; degraded → deterministic stands).
 *The route NEVER hallucinates outside injected facts and NEVER throws LLM
 *errors into the response path (same contract as ai-routes.ts).
 */
import { Router, type Request, type Response } from 'express';
import { asyncHandler, badRequest, forbidden } from '@faltu/utils/error';
import type { GatewayLike } from './ai-routes.js';

export interface SparkFacts {
  /** Trailing-window report — same aggregate the Owner's Hub shows. */
  windowDays: number;
  salesPaisa: number;
  orders: number;
  cancelled: number;
  /** Previous equal window sales — delta honesty for "did I do better?". */
  prevSalesPaisa: number | null;
  ratingAvg: number | null;
  ratingCount: number;
  topDish: { name: string; qty: number } | null;
}

export interface SparkDeps {
  report: (storeId: string, days: number) => Promise<{
    windowDays: number;
    today: { salesPaisa: number; orders: number; cancelled: number };
    window: { salesPaisa: number; orders: number; cancelled: number };
    prevWindow: { salesPaisa: number; orders: number };
    byHour: unknown[];
  }>;
  ratingSummary: (storeId: string) => Promise<{
    average: number;
    count: number;
  } | null>;
  topDishes: (
    storeId: string,
    days: number,
    take: number,
  ) => Promise<{ name: string | null; qty: number }[]>;
  gateway: GatewayLike;
  llmEnabled: boolean;
}

const SPARK_ROLES = new Set(['partner', 'manager', 'admin', 'support']);

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

const paisa = (p: number): string => {
  const rupees = Math.round(p) / 100;
  return `₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

/** Deterministic grammar: keyword → fact sentence. Order matters little —
 *  intents are disjoint enough; revenue outranks orders when both appear. */
export function sparkDeterministicAnswer(question: string, f: SparkFacts): string {
  const q = question.toLowerCase();
  if (/\b(cancel|cancelled|canceled|reject|rejects|refuse)/.test(q)) {
    if (f.orders === 0) return `No orders landed in the last ${f.windowDays} days, so there is nothing to have cancelled.`;
    const share = Math.round((f.cancelled / f.orders) * 100);
    return `You cancelled ${f.cancelled} of ${f.orders} orders in the last ${f.windowDays} days (${share}%).`;
  }
  if (/\b(rating|review|star|feedback)/.test(q)) {
    if (!f.ratingCount || f.ratingAvg == null) {
      return `No ratings in yet for this window — they will show once buyers start reviewing.`;
    }
    return `Your average rating is ${f.ratingAvg.toFixed(1)}★ from ${f.ratingCount} review${f.ratingCount === 1 ? '' : 's'}.`;
  }
  if (/\b(best|top|dish|item|popular|selling|bestseller)/.test(q)) {
    if (!f.topDish) return `No item sales in the last ${f.windowDays} days yet, so no bestseller.`;
    return `Your best seller in the last ${f.windowDays} days is ${f.topDish.name ?? 'an unlisted item'} — ${f.topDish.qty} units sold.`;
  }
  if (/\b(revenue|sale|sales|money|earn|turnover|business)/.test(q)) {
    if (f.prevSalesPaisa == null || f.prevSalesPaisa === 0) {
      return `Sales in the last ${f.windowDays} days: ${paisa(f.salesPaisa)} across ${f.orders} orders.`;
    }
    const delta = Math.round(((f.salesPaisa - f.prevSalesPaisa) / f.prevSalesPaisa) * 100);
    return `Sales in the last ${f.windowDays} days: ${paisa(f.salesPaisa)} across ${f.orders} orders — ${delta >= 0 ? 'up' : 'down'} ${Math.abs(delta)}% vs the previous window.`;
  }
  if (/\b(order|volume|demand)/.test(q)) {
    return `You took ${f.orders} orders in the last ${f.windowDays} days (${paisa(f.salesPaisa)}).`;
  }
  // Overview fallback — one sentence per fact source, compact.
  const ratingBit =
    f.ratingCount && f.ratingAvg != null ? ` ${f.ratingAvg.toFixed(1)}★ from ${f.ratingCount} reviews.` : '';
  const dishBit = f.topDish ? ` Best seller: ${f.topDish.name ?? 'an unlisted item'} (${f.topDish.qty} units).` : '';
  return `Last ${f.windowDays} days: ${paisa(f.salesPaisa)} across ${f.orders} orders, ${f.cancelled} cancelled.${ratingBit}${dishBit}`;
}

type ReportView = Awaited<ReturnType<SparkDeps['report']>>;

export async function sparkFacts(
  storeId: string,
  deps: SparkDeps,
  days = 7,
): Promise<SparkFacts> {
  const [report, rating, top] = await Promise.all([
    deps.report(storeId, days).catch(() => null),
    deps.ratingSummary(storeId).catch(() => null),
    deps.topDishes(storeId, days, 1).catch(() => []),
  ]);
  const nullReport: ReportView = {
    windowDays: days,
    today: { salesPaisa: 0, orders: 0, cancelled: 0 },
    window: { salesPaisa: 0, orders: 0, cancelled: 0 },
    prevWindow: { salesPaisa: 0, orders: 0 },
    byHour: [],
  };
  const r = report ?? nullReport;
  return {
    windowDays: r.windowDays,
    salesPaisa: r.window.salesPaisa,
    orders: r.window.orders,
    cancelled: r.window.cancelled,
    prevSalesPaisa: r.prevWindow.salesPaisa ?? null,
    ratingAvg: rating && rating.count > 0 ? rating.average : null,
    ratingCount: rating ? rating.count : 0,
    topDish: top[0] ? { name: top[0].name ?? '', qty: top[0].qty } : null,
  };
}

export function createSparkRoutes(deps: SparkDeps): ReturnType<typeof Router> {
  const router: ReturnType<typeof Router> = Router();

  router.post(
    '/ask',
    asyncHandler(async (req: Request, res: Response) => {
      const user = (req as unknown as Record<string, unknown>).user as {
        role: string;
        storeId?: string | null;
      };
      const storeId = asString((req.body ?? {})['storeId']);
      if (!storeId) throw badRequest('storeId required');
      if (!SPARK_ROLES.has(user.role)) {
        throw forbidden(`Not permitted for the ${user.role || 'unknown'} role`);
      }
      if ((user.role === 'partner' || user.role === 'manager') && user.storeId !== storeId) {
        throw forbidden('Not allowed to view this store');
      }
      const question = asString((req.body ?? {})['question']).trim().slice(0, 300);
      if (!question) throw badRequest('question required');

      const facts = await sparkFacts(storeId, deps);
      let answer = sparkDeterministicAnswer(question, facts);
      if (deps.llmEnabled) {
        try {
          const out = await deps.gateway.generate({
            feature: 'assistant',
            messages: [
              {
                role: 'system',
                content:
                  'You are Spark, a restaurant partner console assistant. Answer in at most 2 short sentences using ONLY the JSON facts given. Keep rupee amounts as ₹. If the question is not answerable from the facts, say which topics you can answer instead. Never invent numbers.',
              },
              { role: 'user', content: JSON.stringify({ question, facts }) },
            ],
          });
          if (!out.degraded && out.text.trim()) answer = out.text.trim().slice(0, 600);
        } catch {
          // degraded → deterministic answer stands
        }
      }
      res.json({ answer, facts, source: deps.llmEnabled ? 'llm-or-facts' : 'facts' });
    }),
  );

  return router;
}
