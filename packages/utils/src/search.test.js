import { describe, it, expect } from 'vitest';
import { correctQuery, correctTypo, fuzzyMatch } from './search.js';
describe('correctTypo', () => {
    it('corrects known misspellings', () => {
        expect(correctTypo('briyani')).toBe('biryani');
        expect(correctTypo('piza')).toBe('pizza');
        expect(correctTypo('chiken')).toBe('chicken');
    });
    it('returns null for unknown words', () => {
        expect(correctTypo('milk')).toBeNull();
        expect(correctTypo('xyz123')).toBeNull();
        expect(correctTypo('')).toBeNull();
    });
    it('is case-insensitive', () => {
        expect(correctTypo('BRIYANI')).toBe('biryani');
    });
});
describe('correctQuery', () => {
    it('corrects every misspelled token', () => {
        expect(correctQuery('briyani rice')).toBe('biryani rice');
        expect(correctQuery('chiken burger')).toBe('chicken burger');
    });
    it('preserves whitespace', () => {
        expect(correctQuery('  piza   with  mozerella ')).toBe('  pizza   with  mozerella ');
    });
    it('returns the input when nothing matches', () => {
        expect(correctQuery('milk powder')).toBe('milk powder');
        expect(correctQuery('xyz123')).toBe('xyz123');
    });
});
describe('fuzzyMatch', () => {
    it('is a case-insensitive substring match', () => {
        expect(fuzzyMatch('rice', 'Basmati Rice 5kg')).toBe(true);
        expect(fuzzyMatch('RICE', 'basmati rice')).toBe(true);
        expect(fuzzyMatch('xyz', 'rice')).toBe(false);
    });
});
//# sourceMappingURL=search.test.js.map