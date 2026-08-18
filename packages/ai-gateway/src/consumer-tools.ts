/** C.4 — Consumer agent gateway (MCP-style tools, headless core).
 *  Tools: search_products, create_cart, add_line_item, calculate_totals,
 *  authorize_payment, complete_checkout. Tiered identity (anonymous /
 *  authenticated / premium), per-tier rate buckets, per-tool allowlist
 *  parameter validation, append-only audit trail, per-tool 503 degradation
 *  codes. Impls are injected (module boundary: gateway never imports domain
 *  modules directly). */

import { createHash } from 'node:crypto';

export type AgentTier = 'anonymous' | 'authenticated' | 'premium';

export type ToolName =
  | 'search_products'
  | 'create_cart'
  | 'add_line_item'
  | 'calculate_totals'
  | 'authorize_payment'
  | 'complete_checkout'
  | 'reorder_from_history'
  | 'voice_order';

interface FieldRule {
  max?: number;
  min?: number;
  required?: boolean;
}

export const TOOL_SCHEMAS: Record<ToolName, Record<string, FieldRule>> = {
  search_products: { query: { max: 200, required: true }, storeId: { max: 64 }, limit: { min: 1, max: 50 } },
  create_cart: { storeId: { max: 64, required: true }, items: { max: 50 } },
  add_line_item: { cartId: { max: 64, required: true }, productId: { max: 64, required: true }, quantity: { min: 1, max: 99, required: true } },
  calculate_totals: { cartId: { max: 64, required: true } },
  authorize_payment: { cartId: { max: 64, required: true } },
  complete_checkout: { cartId: { max: 64, required: true }, paymentId: { max: 64, required: true } },
  reorder_from_history: { limit: { min: 1, max: 50 } },
  voice_order: { text: { max: 500, required: true } },
};

const TIER_RATE_PER_MIN: Record<AgentTier, number> = { anonymous: 10, authenticated: 100, premium: 1_000 };
const TIER_TOOLS: Record<AgentTier, ToolName[]> = {
  anonymous: ['search_products'],
  authenticated: Object.keys(TOOL_SCHEMAS) as ToolName[],
  premium: Object.keys(TOOL_SCHEMAS) as ToolName[],
};

export function resolveTier(apiKey: string | undefined): AgentTier {
  if (!apiKey) return 'anonymous';
  if (apiKey.startsWith('faltu-premium-') && apiKey.length >= 24) return 'premium';
  if (apiKey.startsWith('faltu-') && apiKey.length >= 16) return 'authenticated';
  return 'anonymous';
}

/** strip control characters from a string value */
export function cleanValue(v: string): string {
  return [...v].filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join('');
}

export function validateParams(tool: ToolName, params: Record<string, unknown>): boolean {
  const schema = TOOL_SCHEMAS[tool];
  for (const [field, rule] of Object.entries(schema)) {
    const value = params[field];
    if (rule.required && value === undefined) return false;
    if (value === undefined) continue;
    if (typeof value === 'string') {
      const clean = cleanValue(value);
      if (clean.length > (rule.max ?? Infinity)) return false;
    } else if (typeof value === 'number') {
      if (rule.min !== undefined && value < rule.min) return false;
      if (rule.max !== undefined && value > rule.max) return false;
      if (!Number.isInteger(value)) return false;
    } else {
      return false;
    }
  }
  return true;
}

export interface AgentImpls {
  search: (query: string) => Promise<{ productId: string; name: string; unitPaisa: number }[]>;
  createCart: (storeId: string) => Promise<{ cartId: string; storeId: string; items: unknown[] }>;
  addLineItem: (cartId: string, productId: string, quantity: number) => Promise<{ cartId: string; productId: string; quantity: number }>;
  calculateTotals: (cartId: string) => Promise<{ cartId: string; totalPaisa: number }>;
  authorizePayment: (cartId: string) => Promise<{ paymentId: string; cartId: string; authorized: boolean }>;
  /** A.3 — pick the best order to reorder (deterministic fallback: recency
   *  + stock coverage + typical hour) */
  reorderFromHistory: (limit: number) => Promise<{ orderId: string; reason: string }>;
  /** A.4 — parse a voice utterance into intent + items (human escalation on fallback) */
  parseVoice: (text: string) => Promise<{ intent: string; items: string[] }>;
  completeCheckout: (cartId: string, paymentId: string) => Promise<{ orderId: string; cartId: string; paymentId: string }>;
}

export interface AgentCallResult {
  ok: boolean;
  code?: 'RATE_LIMITED' | 'FORBIDDEN' | 'PARAMETER_INVALID' | 'CART_DEGRADED' | 'PAYMENT_DEGRADED' | 'ENGINE_DEGRADED';
  data?: unknown;
}

export interface AuditEntry {
  at: number;
  agentTier: AgentTier;
  tool: ToolName;
  paramsHash: string;
  success: boolean;
  errorCode?: string;
  durationMs: number;
}

const ERROR_TOOL: Record<ToolName, AgentCallResult['code']> = {
  search_products: 'ENGINE_DEGRADED',
  create_cart: 'CART_DEGRADED',
  add_line_item: 'CART_DEGRADED',
  calculate_totals: 'CART_DEGRADED',
  authorize_payment: 'PAYMENT_DEGRADED',
  complete_checkout: 'PAYMENT_DEGRADED',
  reorder_from_history: 'ENGINE_DEGRADED',
  voice_order: 'ENGINE_DEGRADED',
};

export interface ConsumerAgent {
  call: (req: { tool: ToolName; params: Record<string, unknown> }) => Promise<AgentCallResult>;
  auditLog: () => AuditEntry[];
}

export function createConsumerAgent(opts: { tier: AgentTier; impls: AgentImpls; now?: () => number }): ConsumerAgent {
  const { tier, impls } = opts;
  const now = opts.now ?? Date.now;
  const rateLimitPerMin = TIER_RATE_PER_MIN[tier];
  const allowed = TIER_TOOLS[tier];
  const audit: AuditEntry[] = [];
  const hits: number[] = [];

  return {
    auditLog: () => [...audit],
    async call({ tool, params }) {
      const started = now();
      const stamp = (entry: { success: boolean; errorCode?: string; paramsHash?: string }) => {
        audit.push({
          at: started,
          agentTier: tier,
          tool,
          paramsHash: entry.paramsHash ?? createHash('sha256').update(JSON.stringify(params)).digest('hex'),
          success: entry.success,
          errorCode: entry.errorCode,
          durationMs: now() - started,
        });
      };
      if (!allowed.includes(tool)) {
        stamp({ success: false, errorCode: 'FORBIDDEN' });
        return { ok: false, code: 'FORBIDDEN' };
      }
      const windowStart = started - 60_000;
      while (hits.length > 0 && hits[0]! < windowStart) hits.shift();
      if (hits.length >= rateLimitPerMin) {
        stamp({ success: false, errorCode: 'RATE_LIMITED' });
        return { ok: false, code: 'RATE_LIMITED' };
      }
      if (!validateParams(tool, params)) {
        stamp({ success: false, errorCode: 'PARAMETER_INVALID' });
        return { ok: false, code: 'PARAMETER_INVALID' };
      }
      hits.push(started);
      const str = (k: string) => cleanValue(String(params[k] ?? ''));
      try {
        const data = await (async () => {
          switch (tool) {
            case 'search_products':
              return impls.search(str('query'));
            case 'create_cart':
              return impls.createCart(str('storeId'));
            case 'add_line_item':
              return impls.addLineItem(str('cartId'), str('productId'), Number(params.quantity));
            case 'calculate_totals':
              return impls.calculateTotals(str('cartId'));
            case 'authorize_payment':
              return impls.authorizePayment(str('cartId'));
            case 'complete_checkout':
              return impls.completeCheckout(str('cartId'), str('paymentId'));
            case 'reorder_from_history':
              return impls.reorderFromHistory(Number(params.limit ?? 10));
            case 'voice_order':
              return impls.parseVoice(str('text'));
          }
        })();
        stamp({ success: true });
        return { ok: true, data };
      } catch {
        const code = ERROR_TOOL[tool];
        stamp({ success: false, errorCode: code });
        return { ok: false, code };
      }
    },
  };
}