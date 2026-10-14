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
