/** AI feature mounts (plan C.4/D.3) — prototype-gated, deterministic impls.
 *  Impls are in-memory seams: real catalog/checkout/LLM wiring is the prod
 *  follow-up. Routes: /ai/agent, /ai/analytics, /ai/mcp, /ai/experiments. */

import { Router, type Request, type Response } from 'express';
import {
  createConsumerAgent,
  createMcpSession,
  handleA2a,
  handleMcpHttp,
  memMcpSessions,
  memA2aTasks,
  buildAgentCard,
  runAssistantGraph,
  runExperimentPipeline,
  evaluateExperiment,
  assignVariant,
  resolveTier,
  TOOL_SCHEMAS,
  type AgentImpls,
  type AgentTier,
  type McpHttpDeps,
  type ToolName,
  type Variant,
} from '@faltu/ai-gateway';
import { parseAnalyticsQuery, runAnalyticsQuery } from '@faltu/modules/retail-media';
import { requireAuth, requireRole } from '@faltu/utils/auth';
import { asyncHandler, badRequest } from '@faltu/utils/error';
import { logger } from '@faltu/utils/logger';

interface CatalogItem {
  productId: string;
  name: string;
  unitPaisa: number;
}

const CATALOG: CatalogItem[] = [
  { productId: 'p-1', name: 'Amul Taaza 500ml', unitPaisa: 2_600 },
  { productId: 'p-2', name: 'Britannia Good Day 100g', unitPaisa: 1_000 },
  { productId: 'p-3', name: 'Tata Salt 1kg', unitPaisa: 2_800 },
  { productId: 'p-4', name: 'Fortune Sunflower Oil 1L', unitPaisa: 14_500 },
];

const carts = new Map<string, { storeId: string; items: { productId: string; quantity: number }[] }>();
let nextCart = 1;
let nextPayment = 1;

// ponytail: deterministic in-memory agent impls; swap for Prisma/catalog on the prod path
const agentImpls: AgentImpls = {
  search: async (query) => CATALOG.filter((c) => c.name.toLowerCase().includes(query.toLowerCase())),
  createCart: async (storeId) => {
    const cartId = `cart-${nextCart++}`;
    carts.set(cartId, { storeId, items: [] });
    return { cartId, storeId, items: [] };
  },
  addLineItem: async (cartId, productId, quantity) => {
    const cart = carts.get(cartId);
    if (!cart) throw new Error('cart not found');
    cart.items.push({ productId, quantity });
    return { cartId, productId, quantity };
  },
  calculateTotals: async (cartId) => {
    const cart = carts.get(cartId);
    if (!cart) throw new Error('cart not found');
    const totalPaisa = cart.items.reduce((sum, it) => {
      const item = CATALOG.find((c) => c.productId === it.productId);
      return sum + (item?.unitPaisa ?? 0) * it.quantity;
    }, 0);
    return { cartId, totalPaisa };
  },
  authorizePayment: async (cartId) => {
    if (!carts.has(cartId)) throw new Error('cart not found');
    return { paymentId: `pay-${nextPayment++}`, cartId, authorized: true };
  },
  completeCheckout: async (cartId, paymentId) => ({ cartId, paymentId, orderId: `ord-${Date.now()}` }),
  reorderFromHistory: async (limit) => ({ orderId: 'ord-100', reason: `most recent successful order (of last ${limit})` }),
  parseVoice: async (text) => ({ intent: /reorder|usual|again/i.test(text) ? 'reorder' : 'fallback', items: [] }),
};

// C.3 V3 analytics seed rows (across pins, products, days)
const ANALYTICS_ROWS: Record<string, number | string>[] = [
  { pin: '560001', product: 'milk', day: '2026-08-01', revenuePaisa: 120_000, orders: 48, clicks: 900, impressions: 30_000, spendPaisa: 6_000 },
  { pin: '560001', product: 'milk', day: '2026-08-02', revenuePaisa: 135_000, orders: 54, clicks: 1_000, impressions: 32_000, spendPaisa: 6_000 },
  { pin: '560001', product: 'oil', day: '2026-08-01', revenuePaisa: 88_000, orders: 22, clicks: 400, impressions: 12_000, spendPaisa: 2_500 },
  { pin: '700001', product: 'milk', day: '2026-08-01', revenuePaisa: 60_000, orders: 25, clicks: 350, impressions: 9_000, spendPaisa: 1_800 },
  { pin: '700001', product: 'salt', day: '2026-08-02', revenuePaisa: 30_000, orders: 30, clicks: 300, impressions: 8_000, spendPaisa: 1_200 },
  { pin: '110001', product: 'oil', day: '2026-08-02', revenuePaisa: 45_000, orders: 12, clicks: 200, impressions: 6_000, spendPaisa: 1_000 },
];

// D.3 deterministic experiment agents (LLM seams)
const experimentAgents = {
  analyze: async (signal: { text: string; confidence: number }) => ({ hypothesis: `hypothesis for: ${signal.text}`, confidence: signal.confidence }),
  generate: async (h: { hypothesis: string }) => [
    { id: 'v1', copy: `Offer: ${h.hypothesis} — free delivery today` },
    { id: 'v2', copy: `Now at Faltu: ${h.hypothesis} — 10% off` },
  ],
  safety: async (variants: Variant[]) => variants,
};

/** Shared card + base URL so the well-known route and /ai/a2a never drift. */
export const a2aPublicBaseUrl = (): string =>
  process.env['A2A_PUBLIC_BASE_URL'] ?? 'http://localhost:3000';

export function createAiRoutes(opts: { requireAdmin?: boolean } = {}): Router {
  const router = Router();
  const admin = opts.requireAdmin ?? false;
  const guard = admin ? [requireAuth, requireRole('admin')] : [requireAuth];

  // C.4 Streamable-HTTP transport: shared session store across requests;
  // tier resolved per call from the API key — sessions bind to their
  // initializing tier so a lower-privilege key can't ride a higher session.
  const mcpSessions = memMcpSessions();
  const mcpHttpDeps = (tier: AgentTier): McpHttpDeps => ({
    createSession: (sessionTier) =>
      createMcpSession({ tier: (sessionTier as AgentTier | undefined) ?? tier, impls: agentImpls }),
    sessions: mcpSessions,
  });
  const mcpHandler =
    (method: 'GET' | 'POST' | 'DELETE') =>
    async (req: Request, res: Response): Promise<void> => {
      const tier = resolveTier(req.headers['x-api-key'] as string | undefined);
      const out = await handleMcpHttp(mcpHttpDeps(tier), {
        method,
        body: req.body ?? {},
        sessionId: req.headers['mcp-session-id'] as string | undefined,
        accept: req.headers['accept'] as string | undefined,
        tier,
      });
      if (out.sessionId) res.setHeader('Mcp-Session-Id', out.sessionId);
      if (out.contentType) res.setHeader('Content-Type', out.contentType);
      res.status(out.status);
      if (out.body === undefined) {
        res.end();
        return;
      }
      res.send(out.body);
    };

  router.post('/mcp', ...guard, asyncHandler(mcpHandler('POST')));
  router.get('/mcp', ...guard, asyncHandler(mcpHandler('GET')));
  router.delete('/mcp', ...guard, asyncHandler(mcpHandler('DELETE')));

  router.post(
    '/agent',
    ...guard,
    asyncHandler(async (req: Request, res: Response) => {
      const tier = resolveTier(req.headers['x-api-key'] as string | undefined);
      const agent = createConsumerAgent({ tier, impls: agentImpls });
      const { tool, params } = req.body ?? {};
      if (typeof tool !== 'string' || !(tool in TOOL_SCHEMAS)) throw badRequest('unknown tool');
      const out = await agent.call({ tool: tool as ToolName, params: params ?? {} });
      res.json({ tier, ...out });
    }),
  );

  router.post(
    '/analytics',
    ...guard,
    asyncHandler(async (req: Request, res: Response) => {
      const { query } = req.body ?? {};
      if (typeof query !== 'string') throw badRequest('query required');
      const parsed = parseAnalyticsQuery(query);
      if (!parsed) throw badRequest('unrecognized analytics query');
      res.json({ query: parsed, rows: runAnalyticsQuery(ANALYTICS_ROWS, parsed) });
    }),
  );

  router.post(
    '/experiments/run',
    ...guard,
    asyncHandler(async (req: Request, res: Response) => {
      const { text, confidence, surface, activeExperiments } = req.body ?? {};
      const out = await runExperimentPipeline({
        signal: { text: String(text ?? ''), confidence: Number(confidence ?? 0.85) },
        agents: experimentAgents,
        surface: typeof surface === 'string' ? surface : undefined,
        activeExperiments: Array.isArray(activeExperiments) ? activeExperiments : [],
      });
      res.json(out);
    }),
  );

  router.post(
    '/experiments/evaluate',
    ...guard,
    asyncHandler(async (req: Request, res: Response) => {
      const { control, variant, extensionsUsed } = req.body ?? {};
      res.json(
        evaluateExperiment({
          control: { conversions: Number(control?.conversions), total: Number(control?.total) },
          variant: { conversions: Number(variant?.conversions), total: Number(variant?.total) },
          extensionsUsed: Number(extensionsUsed ?? 0),
        }),
      );
    }),
  );

  router.get(
    '/experiments/:id/variant/:userId',
    ...guard,
    asyncHandler(async (req: Request, res: Response) => {
      res.json({ variant: assignVariant(String(req.params.id), String(req.params.userId)) });
    }),
  );

  // C.4 A2A adapter (v0.2.6 JSON-RPC binding): external agents discover the
  // card, send a natural-language task, get back the cart proposal as an
  // artifact. Same deterministic pipeline as /assistant (heuristic LLM seam).
  const agentCard = buildAgentCard({ url: `${a2aPublicBaseUrl()}/ai/a2a` });
  const a2aTasks = memA2aTasks();

  router.get('/a2a/agent-card.json', (_req: Request, res: Response) => {
    res.json(agentCard);
  });

  router.post(
    '/a2a',
    ...guard,
    asyncHandler(async (req: Request, res: Response) => {
      const out = await handleA2a(
        {
          runTask: async (text) => {
            const r = await runAssistantGraph(text, {
              llm: async () => {
                throw new Error('llm unavailable');
              },
              retrieveCandidates: (query) => agentImpls.search(query),
            });
            return { summary: r.summary, data: r.cart };
          },
          onTaskError: (e) => logger.warn({ err: e }, 'a2a task failed'),
        },
        a2aTasks,
        req.body ?? {},
      );
      res.json(out);
    }),
  );

  return router;
}