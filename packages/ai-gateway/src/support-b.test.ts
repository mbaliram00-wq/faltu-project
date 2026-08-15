import { describe, it, expect } from 'vitest';
import { parseSupportVoiceIntent, classifyTicket, suggestReplies } from './degraded.js';

describe('B.4 — support voice intent over phone', () => {
  it('classifies track / returns / delay / human / fallback', () => {
    expect(parseSupportVoiceIntent('where is my order').intent).toBe('track');
    expect(parseSupportVoiceIntent('I want a refund').intent).toBe('returns');
    expect(parseSupportVoiceIntent('it is very late, what happened').intent).toBe('delay');
    expect(parseSupportVoiceIntent('talk to a human please').intent).toBe('human');
    expect(parseSupportVoiceIntent('tell me a joke').intent).toBe('fallback');
  });

  it('extracts an order reference when present', () => {
    const p = parseSupportVoiceIntent('status of order FALTU-8F3K2Q');
    expect(p.orderRef).toBe('FALTU-8F3K2Q');
    expect(parseSupportVoiceIntent('where is my order').orderRef).toBeUndefined();
  });
});

describe('B.6 — ticket triage + reply suggestions', () => {
  it('classifies by keyword: delay / item-issue / refund / other', () => {
    expect(classifyTicket('order late by 40 min')).toBe('delay');
    expect(classifyTicket('received broken egg tray')).toBe('item-issue');
    expect(classifyTicket('I want my money back')).toBe('refund');
    expect(classifyTicket('can you share store hours')).toBe('other');
  });

  it('suggests exactly 3 canned replies, one per priority', () => {
    const replies = suggestReplies('item broken');
    expect(replies).toHaveLength(3);
    expect(replies.map((r) => r.priority)).toEqual(['first', 'escalation', 'resolution']);
    for (const r of replies) expect(r.text.length).toBeGreaterThan(0);
  });
});