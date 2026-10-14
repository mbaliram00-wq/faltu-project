import { describe, it, expect } from 'vitest';
import { classifyText, llmClassify, severityFromClasses } from './classifier.js';
describe('classifyText (deterministic keyword scoring)', () => {
    it('gross abuse text scores abuse >= 0.5', () => {
        const c = classifyText('you stupid idiot, worthless loser, go to hell');
        expect(c.abuse).toBeGreaterThanOrEqual(0.5);
        expect(c.spam).toBe(0);
        expect(c.harassment).toBe(0);
        expect(c.sexual).toBe(0);
    });
    it('spam text scores spam >= 0.5', () => {
        const c = classifyText('buy now cheap discount, guaranteed deal!');
        expect(c.spam).toBeGreaterThanOrEqual(0.5);
    });
    it('clean text scores ~0 on every class', () => {
        const c = classifyText('Fresh organic tomatoes, farm picked and delivered today');
        expect(c).toEqual({ abuse: 0, spam: 0, harassment: 0, sexual: 0 });
    });
    it('harassment threats and sexual terms classify to their classes', () => {
        const c = classifyText('I will kill you and hurt your family');
        expect(c.harassment).toBeGreaterThanOrEqual(0.5);
        const s = classifyText('sexy naked pics, horny escort');
        expect(s.sexual).toBeGreaterThanOrEqual(0.5);
    });
    it('severity thresholds: >0.6 high, >0.3 medium, >0 low, 0 none', () => {
        expect(severityFromClasses({ abuse: 0.7, spam: 0, harassment: 0, sexual: 0 })).toBe('high');
        expect(severityFromClasses({ abuse: 0.4, spam: 0, harassment: 0, sexual: 0 })).toBe('medium');
        expect(severityFromClasses({ abuse: 0.1, spam: 0, harassment: 0, sexual: 0 })).toBe('low');
        expect(severityFromClasses({ abuse: 0, spam: 0, harassment: 0, sexual: 0 })).toBe('none');
    });
});
describe('llmClassify (LLM seam)', () => {
    it('surfaces intent/severity/summary from valid JSON (tolerant to prose)', async () => {
        const out = await llmClassify('buy cheap followers now', {
            llm: async () => `Sure, here it is: ${JSON.stringify({
                intent: 'spam',
                severity: 'medium',
                summary: 'Promotional spam with follower-buying pitch',
            })}`,
        });
        expect(out).toEqual({
            intent: 'spam',
            severity: 'medium',
            summary: 'Promotional spam with follower-buying pitch',
        });
    });
    it('garbage from seam falls back: intent other, severity matches classifyText', async () => {
        const text = 'you stupid idiot worthless loser';
        const out = await llmClassify(text, { llm: async () => 'sorry, no json here' });
        expect(out.intent).toBe('other');
        expect(out.severity).toBe(severityFromClasses(classifyText(text)));
        expect(out.summary).toContain('Deterministic');
    });
    it('misshapen json (bad fields) falls back too', async () => {
        const out = await llmClassify('whatever', {
            llm: async () => JSON.stringify({ intent: 'banana', severity: 'extreme', summary: 42 }),
        });
        expect(out.intent).toBe('other');
        expect(out.severity).toBe('none');
    });
    it('no seam returns deterministic fallback', async () => {
        const out = await llmClassify('Fresh organic tomatoes, farm picked');
        expect(out).toEqual({ intent: 'other', severity: 'none', summary: 'No classifier signal' });
    });
    it('seam throwing rejects to fallback', async () => {
        const out = await llmClassify('buy cheap now', {
            llm: async () => {
                throw new Error('provider down');
            },
        });
        expect(out.intent).toBe('other');
        expect(out.severity).toBe(severityFromClasses(classifyText('buy cheap now')));
    });
});
//# sourceMappingURL=classifier.test.js.map