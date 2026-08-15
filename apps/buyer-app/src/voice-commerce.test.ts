import { describe, it, expect } from 'vitest';
import { parseItemList, resolveVoiceAction, voiceConfirmation, VOICE_LATENCY_TARGETS } from './voice-commerce.js';

describe('A.4 — voice item list parsing', () => {
  it('parses multi-item utterances with units', () => {
    const items = parseItemList('500g onions, a dozen eggs, 1L milk');
    expect(items).toEqual([
      { name: 'onions', quantity: 500, unit: 'g' },
      { name: 'eggs', quantity: 12, unit: 'count' },
      { name: 'milk', quantity: 1, unit: 'L' },
    ]);
  });

  it('parses kg and ml', () => {
    const items = parseItemList('2 kg onions and 350 ml cream');
    expect(items).toEqual([
      { name: 'onions', quantity: 2000, unit: 'g' },
      { name: 'cream', quantity: 350, unit: 'ml' },
    ]);
  });

  it('handles bare item names without quantity', () => {
    expect(parseItemList('bread')).toEqual([{ name: 'bread', quantity: 1, unit: 'count' }]);
  });

  it('rejects an empty utterance', () => {
    expect(() => parseItemList('')).toThrow(/items/);
  });
});

describe('A.4 — voice action mapping', () => {
  it('maps each intent to a service target', () => {
    expect(resolveVoiceAction('reorder')).toMatchObject({ target: 'order', endpoint: 'reorder' });
    expect(resolveVoiceAction('add')).toMatchObject({ target: 'cart', endpoint: 'batch-add' });
    expect(resolveVoiceAction('checkout')).toMatchObject({ target: 'order', endpoint: 'checkout' });
    expect(resolveVoiceAction('navigate')).toMatchObject({ target: 'deep-link' });
    expect(resolveVoiceAction('fallback')).toMatchObject({ target: 'human' });
  });

  it('exposes latency targets per the plan', () => {
    expect(VOICE_LATENCY_TARGETS.reorder).toBeLessThanOrEqual(2000);
    expect(VOICE_LATENCY_TARGETS.search).toBeLessThanOrEqual(3000);
    expect(VOICE_LATENCY_TARGETS.checkout).toBeLessThanOrEqual(5000);
  });
});

describe('A.4 — spoken confirmation', () => {
  it('confirms an add with the parsed items', () => {
    const phrase = voiceConfirmation('add', parseItemList('500g onions'));
    expect(phrase).toContain('onions');
    expect(phrase).toContain('cart');
  });

  it('confirms reorder', () => {
    expect(voiceConfirmation('reorder', [])).toContain('last order');
  });
});