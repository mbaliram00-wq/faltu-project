/**
 * A.1/A.3/A.4 — Degraded deterministic outputs (fallback tier after cloud →
 * local → cached) and the deterministic cores those features fall back to.
 */

export type FeatureName =
  | 'reorder'
  | 'search'
  | 'voice'
  | 'substitution'
  | 'assistant'
  | 'support-reply'
  | 'support-summary'
  | 'support-voice'
  | 'moderation';

export const DEGRADED_OUTPUTS: Record<FeatureName, string> = {
  reorder: 'most recent successful order',
  search: 'BM25 keyword search only; no vector reranking',
  voice: 'keyword-based intent parse; escalate to human on no match',
  substitution: 'deterministic V1 scoring (price proximity + name tokens)',
  assistant: 'regex intent → keyword search → price filter',
  'support-reply': 'static reply template',
  'support-voice': 'orders, returns, delays; escalate to human on no match',
  'support-summary': 'status summary',
  moderation: 'allow through; flag for async human review',
};

/** A.3 — Deterministic reorder candidate: most recent successful order,
 * preferring stock coverage and the user's typical purchase hour. */
export interface ReorderOrder {
  orderId: string;
  status: string;
  placedAt: string;
  items: { productId: string; inStock?: boolean }[];
}

export interface ReorderPick {
  orderId: string;
  reason: string;
}

export function pickReorderOrder(
  orders: ReorderOrder[],
  opts: { now: string; typicalHours?: number[] },
): ReorderPick {
  const successful = orders.filter((o) => o.status === 'DELIVERED');
  if (successful.length === 0) throw new Error('no successful order to reorder');
  const now = new Date(opts.now).getTime();
  const ranked = successful
    .map((o) => {
      const ageDays = Math.max(0, (now - new Date(o.placedAt).getTime()) / 86_400_000);
      const items = o.items.length || 1;
      const inStock = o.items.filter((i) => i.inStock !== false).length;
      const stockPct = inStock / items;
      const hour = new Date(o.placedAt).getUTCHours();
      const hourBonus = opts.typicalHours?.includes(hour) ? 20 : 0;
      // stock contribution capped so recency (1 pt/day) stays dominant
      return { o, score: 100 - ageDays + Math.min(50, stockPct * 100) + hourBonus };
    })
    .sort((a, b) => b.score - a.score);
  const best = ranked[0]!;
  return {
    orderId: best.o.orderId,
    reason:
      best.o.items.filter((i) => i.inStock !== false).length / (best.o.items.length || 1) >= 1 &&
      best.o.items.length > 0
        ? 'most recent successful order, fully in stock'
        : 'most recent successful order',
  };
}

/** A.4 — Deterministic voice intent parser (degraded tier, no LLM).
 * Keyword-first, order matters: reorder > remove > modify_qty > checkout >
 * navigate > add > search. Returns 'fallback' → human escalation. */
export type VoiceIntent =
  | 'reorder'
  | 'add'
  | 'remove'
  | 'modify_qty'
  | 'search'
  | 'navigate'
  | 'checkout'
  | 'fallback';

export interface VoiceParse {
  intent: VoiceIntent;
  items: string[];
}

/** B.4 — Support-call voice intent over the phone (rules-first; the LLM
 *  path routes to `support-voice` when available). */
export type SupportVoiceIntent = 'track' | 'returns' | 'delay' | 'human' | 'fallback';

export interface SupportVoiceParse {
  intent: SupportVoiceIntent;
  orderRef?: string;
}

const ORDER_REF_RE = /\b([A-Z]{1,10}-[A-Z0-9]{4,10})\b/;
const SUPPORT_RULES: [SupportVoiceIntent, RegExp][] = [
  ['track', /where is|status|track|deliver|reach/i],
  ['returns', /refund|return|money back|damage|wrong item/i],
  ['delay', /late|delay|long wait|what happened/i],
  ['human', /human|agent|person|talk to/i],
];

export function parseSupportVoiceIntent(utterance: string): SupportVoiceParse {
  const text = utterance.trim();
  const hint = SUPPORT_RULES.find(([, re]) => re.test(text));
  const match = text.toUpperCase().match(ORDER_REF_RE);
  return { intent: hint?.[0] ?? 'fallback', orderRef: match?.[0] };
}

/** B.6 — Keyword triage of a support ticket into a service queue. */
export type TicketCategory = 'delay' | 'item-issue' | 'refund' | 'other';

export function classifyTicket(text: string): TicketCategory {
  const t = text.toLowerCase();
  if (/late|delay|eta|not arrived|30 min|40 min|slow|been an hour/.test(t)) return 'delay';
  if (/broken|missing|wrong item|damaged|spoilt|expired/.test(t)) return 'item-issue';
  if (/refund|money back|charge|price/.test(t)) return 'refund';
  return 'other';
}

export interface ReplySuggestion {
  priority: 'first' | 'escalation' | 'resolution';
  text: string;
}

/** B.6 — Three canned replies (first touch → escalation → resolution).
 *  The live path replaces these with LLM drafts under moderation. */
export function suggestReplies(ticketText: string): ReplySuggestion[] {
  const category = classifyTicket(ticketText);
  const byCategory: Record<TicketCategory, ReplySuggestion[]> = {
    delay: [
      { priority: 'first', text: 'We are on it — your order is delayed, we have flagged it to the store.' },
      { priority: 'escalation', text: 'Escalating to the delivery lead for a live check.' },
      { priority: 'resolution', text: 'Order delivered or full refund initiated — sorry for the delay.' },
    ],
    'item-issue': [
      { priority: 'first', text: 'Sorry for the damaged item — we will replace or refund it.' },
      { priority: 'escalation', text: 'Sent to the store to verify stock for a replacement.' },
      { priority: 'resolution', text: 'Replacement on the way / refund done.' },
    ],
    refund: [
      { priority: 'first', text: 'Refunds are initiated within 2 hours of review.' },
      { priority: 'escalation', text: 'Pushing your case to finance for immediate review.' },
      { priority: 'resolution', text: 'Refund issued — check your payment method.' },
    ],
    other: [
      { priority: 'first', text: 'Thanks for reaching out — we have noted your query.' },
      { priority: 'escalation', text: 'Routing to the right team for a definitive answer.' },
      { priority: 'resolution', text: 'Resolved — reply if anything else comes up.' },
    ],
  };
  return [...byCategory[category]];
}

const KEYWORD_RULES: [VoiceIntent, RegExp][] = [
  ['reorder', /reorder|my usual|last week|order again/i],
  ['remove', /remove|delete|take out/i],
  ['modify_qty', /make it|instead|make that/i],
  ['checkout', /place order|pay now|checkout/i],
  ['navigate', /show me|go to|take me to/i],
  ['add', /add|i want|i need|get me|order/i],
  ['search', /under ₹|\d+\s*(rupees|rs)|find|looking for/i],
];

export function parseVoiceIntent(utterance: string): VoiceParse {
  const text = utterance.trim();
  const hint = KEYWORD_RULES.find(([, re]) => re.test(text));
  if (!hint) return { intent: 'fallback', items: [] };
  const [intent] = hint;
  const parts = text.split(/,|\band\b/i).map((p) => p.trim()).filter(Boolean);
  const FILLER = new Set(['the', 'a', 'an', 'some', 'of', 'it', 'make', 'instead', 'that']);
  const items = parts
    .map((p) => {
      const name = p.replace(/^(?:\d+(?:\.\d+)?\s*(?:kg|litres|liters|litre|ml|dozen|packs|bottles|pack|bottle|g|l)\s*)?(?:of\s+|the\s+|a\s+|an\s+|some\s+)?/i, '');
      const words = name.toLowerCase().match(/[a-z]+/g) ?? [];
      const meaningful = [...words].reverse().find((w) => !FILLER.has(w));
      return meaningful ?? null;
    })
    .filter((w): w is string => w !== null);
  return { intent, items };
}