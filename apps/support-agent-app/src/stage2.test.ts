import { describe, it, expect } from 'vitest';
import { replyCards, aiSummaryChip } from './ai-reply.js';

describe('S2.21 — AI-assisted reply cards', () => {
  it('splits a suggested reply into ≤3 option cards', () => {
    const cards = replyCards('Option 1: ask for photo\nOption 2: offer refund\nOption 3: escalate');
    expect(cards.length).toBe(3);
    expect(cards[0]!.label).toContain('photo');
  });

  it('caps options at 3', () => {
    const cards = replyCards(['a', 'b', 'c', 'd'].join('\n'));
    expect(cards.length).toBe(3);
  });

  it('returns an empty list for empty text', () => {
    expect(replyCards('')).toEqual([]);
  });
});

describe('S2.22 — ticket AI summary header', () => {
  it('builds a tagged summary', () => {
    const chip = aiSummaryChip('Buyer never received order 45 and wants a refund');
    expect(chip.label).toBe('AI summary');
    expect(chip.body).toContain('order 45');
  });

  it('rejects an empty summary', () => {
    expect(() => aiSummaryChip('')).toThrow(/summary/);
  });
});
