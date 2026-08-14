/**
 * S2.21/2.22 — AI-assisted reply cards + AI summary header. Thin wrappers
 * over AiGateway output text; the consumer calls gateway.generate with
 * feature 'support-reply' / 'support-summary'.
 */

export const MAX_REPLY_OPTIONS = 3;

export interface ReplyCard {
  id: number;
  label: string;
}

export function replyCards(suggestedText: string): ReplyCard[] {
  const lines = suggestedText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.slice(0, MAX_REPLY_OPTIONS).map((label, i) => ({ id: i, label }));
}

export interface AiSummaryChip {
  label: string;
  body: string;
}

export function aiSummaryChip(summary: string): AiSummaryChip {
  const body = summary.trim();
  if (!body) throw new Error('ai summary must not be empty');
  return { label: 'AI summary', body };
}
