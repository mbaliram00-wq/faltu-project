import { notFound } from '@faltu/utils/error';
import { findOrderById as repoFindOrderById } from './repository.js';
import { estimateEtaMinutes, orderPhase, RETURN_WINDOW_MS } from './service.js';
import type { Order } from './types.js';

export type CxIntent = 'order_status' | 'eta' | 'refund_policy' | 'unknown';

const STATUS_WORDS = ['status', 'tracking', 'delivered', 'out for', 'where is'];
const ETA_WORDS = ['eta', 'when', 'timing', 'long'];
const REFUND_WORDS = ['refund', 'return', 'money back', 'cancel'];

/** Rules-first intent classification (ai-integration-plan.md B.5). ETA wins over status/refund overlap. */
export function cxIntent(text: string): CxIntent {
  const t = text.toLowerCase();
  if (ETA_WORDS.some((w) => t.includes(w))) return 'eta';
  if (REFUND_WORDS.some((w) => t.includes(w))) return 'refund_policy';
  if (STATUS_WORDS.some((w) => t.includes(w))) return 'order_status';
  return 'unknown';
}

export interface CxReplyDeps {
  findOrderById?: (id: string) => Promise<Order | null>;
  llm?: (query: string, context: string) => Promise<string>;
}

export interface CxReplyResult {
  intent: CxIntent;
  reply: string;
  fallback: boolean;
}

const REFUND_WINDOW_HOURS = Math.round(RETURN_WINDOW_MS / 3_600_000);

function cxContext(order: Order): string {
  return [
    `Order ${order.id}`,
    `buyer ${order.buyerId}`,
    `store ${order.storeId}`,
    `status ${order.status}`,
    `total ${(order.totalPaisa / 100).toFixed(2)}`,
    `created ${order.createdAt}`,
    `updated ${order.updatedAt}`,
    `items ${order.items.length}`,
  ].join(' | ');
}

function cannedReply(intent: CxIntent, order: Order): string {
  const phase = orderPhase(order.status).replace(/_/g, ' ');
  switch (intent) {
    case 'order_status':
      return `Your order ${order.id} is currently ${phase} (status ${order.status}). Last updated ${order.updatedAt}.`;
    case 'eta': {
      const min = estimateEtaMinutes(order.status);
      return min !== null
        ? `Estimated delivery in about ${min} minutes. We deliver within the standard city SLA from dispatch; a live update appears once the rider is assigned.`
        : `Order status is ${order.status}. No live ETA at this stage — standard city SLA applies from dispatch. Contact support for specifics.`;
    }
    case 'refund_policy':
      return `Refunds follow our policy: request a return within ${REFUND_WINDOW_HOURS} hours of delivery, and the refund goes back to your original payment method once the return is completed.`;
    default:
      return `I could not fully understand your query. For help with order ${order.id}, please contact support.`;
  }
}

/** Rules-first canned reply per intent; optional LLM refines when provided (fallback=true). */
export async function cxReply(
  orderId: string,
  query: string,
  deps: CxReplyDeps = {},
): Promise<CxReplyResult> {
  const find = deps.findOrderById ?? repoFindOrderById;
  const order = await find(orderId);
  if (!order) throw notFound('Order');
  const intent = cxIntent(query);
  let reply = cannedReply(intent, order);
  let fallback = false;
  if (deps.llm) {
    try {
      const refined = await deps.llm(query, `${cxContext(order)}\nRules reply: ${reply}`);
      if (refined.trim()) {
        reply = refined.trim();
        fallback = true;
      }
    } catch {
      // rules reply stands when LLM unavailable
    }
  }
  return { intent, reply, fallback };
}