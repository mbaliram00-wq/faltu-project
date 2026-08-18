/**
 * Support-ticket intent classification (moderation ML seam,
 * IMPLEMENTATION_STATUS.md: image/ticket classifiers):
 * deterministic keyword scoring per routing intent 0..1 + optional LLM
 * intent classification. Advisory only — routing hint for support agents.
 */

import { scoreFor } from './classifier.js';

export type TicketIntent =
  | 'refund'
  | 'order_status'
  | 'delivery'
  | 'payment'
  | 'account'
  | 'product'
  | 'other';

export interface TicketClasses {
  refund: number;
  order_status: number;
  delivery: number;
  payment: number;
  account: number;
  product: number;
}

const REFUND_WORDS = [
  'refund', 'refunded', 'reimburs', 'money back', 'refund request',
  'chargeback', 'return my money',
];
const ORDER_STATUS_WORDS = [
  'order', 'tracking', 'status', 'where is my order', 'wismo', 'delay',
  'update', 'placed', 'estimated', 'yet to arrive',
];
const DELIVERY_WORDS = [
  'delivery', 'rider', 'driver', 'address', 'doorstep', 'delivered',
  'pickup', 'not received', 'never came', 'wrong location', 'missing delivery',
];
const PAYMENT_WORDS = [
  'payment', 'paid', 'charged', 'card', 'upi', 'failed', 'deducted',
  'wallet', 'gateway', 'double charge', 'authorization',
];
const ACCOUNT_WORDS = [
  'account', 'login', 'password', 'otp', 'sign in', 'locked', 'profile',
  'email', 'verify', 'phone number', '2fa', 'registered',
];
const PRODUCT_WORDS = [
  'product', 'item', 'damaged', 'broken', 'wrong item', 'expired', 'quality',
  'defective', 'size', 'missing item', 'taste', 'smell',
];

const re = (w: string) => new RegExp(`\\b${w}\\b`);
const REFUND_RE = REFUND_WORDS.map(re);
const ORDER_STATUS_RE = ORDER_STATUS_WORDS.map(re);
const DELIVERY_RE = DELIVERY_WORDS.map(re);
const PAYMENT_RE = PAYMENT_WORDS.map(re);
const ACCOUNT_RE = ACCOUNT_WORDS.map(re);
const PRODUCT_RE = PRODUCT_WORDS.map(re);

/**
 * Deterministic keyword scoring per routing intent; 2+ hits saturate at 1.0.
 * Input is lowercased and non-alphanumerics collapsed to spaces so multi-word
 * phrases match across separators (e.g. "money-back", "money  back").
 */
export function classifyTicket(text: string): TicketClasses {
  const normalized = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  return {
    refund: scoreFor(normalized, REFUND_RE),
    order_status: scoreFor(normalized, ORDER_STATUS_RE),
    delivery: scoreFor(normalized, DELIVERY_RE),
    payment: scoreFor(normalized, PAYMENT_RE),
    account: scoreFor(normalized, ACCOUNT_RE),
    product: scoreFor(normalized, PRODUCT_RE),
  };
}

/** Top scoring intent; 'other' when nothing scores. */
export function topTicketIntent(c: TicketClasses): TicketIntent {
  const best = (Object.keys(c) as Exclude<TicketIntent, 'other'>[]).reduce(
    (acc, name) => (c[name] > c[acc] ? name : acc),
    'refund' as Exclude<TicketIntent, 'other'>,
  );
  return c[best] > 0 ? best : 'other';
}

export interface TicketClassification {
  intent: TicketIntent;
  summary: string;
}

const TICKET_JSON_RE = /\{[^{}]*\}/;
const TICKET_INTENTS: TicketIntent[] = [
  'refund', 'order_status', 'delivery', 'payment', 'account', 'product', 'other',
];

const ticketPrompt = (text: string) =>
  `Classify this customer support ticket for routing. Respond with ONLY a JSON object ` +
  `{"intent": "refund|order_status|delivery|payment|account|product|other", ` +
  `"summary": "short reason"}. Ticket: ${text}`;

/**
 * LLM ticket routing through the seam; any failure falls back to the
 * deterministic classes (intent from the top class, 'other' on no signal).
 */
export async function llmClassifyTicket(
  text: string,
  deps: { llm?: (text: string) => Promise<string> } = {},
): Promise<TicketClassification> {
  if (deps.llm) {
    try {
      const raw = await deps.llm(ticketPrompt(text));
      const match = raw.match(TICKET_JSON_RE);
      if (match) {
        const parsed: unknown = JSON.parse(match[0]);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const o = parsed as Record<string, unknown>;
          const intent = o['intent'] as TicketIntent;
          if (TICKET_INTENTS.includes(intent)) {
            return {
              intent,
              summary: typeof o['summary'] === 'string' ? o['summary'] : '',
            };
          }
        }
      }
    } catch {
      // fall through to deterministic fallback
    }
  }
  const c = classifyTicket(text);
  const intent = topTicketIntent(c);
  return {
    intent,
    summary: intent === 'other' ? 'No classifier signal' : `Deterministic: ${intent}`,
  };
}