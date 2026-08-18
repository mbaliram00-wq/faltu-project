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
  | 'moderation'
  | 'fraud-advisory'
  | 'subst-rerank'
  | 'cx-reply'
  | 'reply-suggestions';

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
  // Live monolith consumers (server.ts) — degraded text must parse cleanly
  // through each consumer's parser (see eval-golden.test.ts):
  'fraud-advisory': 'confidence: 0\nreasoning: LLM unavailable; rules-only scoring\nsuggestion: none',
  'subst-rerank': '[]',
  'cx-reply': 'static reply template',
  'reply-suggestions': '[]',
};
/** A.3 — Deterministic reorder candidate: most recent successful order,
 *  preferring stock coverage and the user's typical purchase hour. */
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
  const fullyInStock = best.o.items.length > 0 && best.o.items.every((i) => i.inStock !== false);
  return {
    orderId: best.o.orderId,
    reason: fullyInStock ? 'most recent successful order, fully in stock' : 'most recent successful order',
  };
}

/** A.4 — Deterministic voice intent parser (degraded tier, no LLM).
 *  Keyword-first, order matters: reorder > remove > modify_qty > checkout >
 *  navigate > add > search. Returns 'fallback' → human escalation. */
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

const KEYWORD_RULES: [VoiceIntent, RegExp][] = [
  ['reorder', /reorder|my usual|last week|order again/i],
  ['remove', /remove|delete|take out/i],
  ['modify_qty', /make it|instead|make that/i],
  ['checkout', /place order|pay now|checkout/i],
  ['navigate', /show me|go to|take me to/i],
  ['add', /add|i want|i need|get me|order/i],
  ['search', /under ₹|\d+\s*(?:rupees|rs)|find|looking for/i],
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
