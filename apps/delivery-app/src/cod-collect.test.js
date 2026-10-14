import { describe, expect, it } from 'vitest';
import { COD_MIN_PAISA, codCollectError, parseRupeesToPaisa } from './cod-collect.js';
describe('parseRupeesToPaisa', () => {
    it('parses whole rupees', () => {
        expect(parseRupeesToPaisa('250')).toBe(25_000);
    });
    it('parses one and two decimal places', () => {
        expect(parseRupeesToPaisa('249.5')).toBe(24_950);
        expect(parseRupeesToPaisa('249.05')).toBe(24_905);
    });
    it('tolerates currency symbol, separators and spaces', () => {
        expect(parseRupeesToPaisa('₹1,249.50')).toBe(124_950);
        expect(parseRupeesToPaisa(' 12 ')).toBe(1_200);
    });
    it('rejects junk, negatives and sub-paisa precision', () => {
        for (const bad of ['', 'abc', '-5', '1.234', '1e3', '12.']) {
            expect(parseRupeesToPaisa(bad)).toBeNull();
        }
    });
});
describe('codCollectError', () => {
    it('accepts any amount up to the outstanding balance', () => {
        expect(codCollectError(1, 25_000)).toBeNull();
        expect(codCollectError(24_999, 25_000)).toBeNull();
        expect(codCollectError(25_000, 25_000)).toBeNull();
    });
    it('refuses more than outstanding — the client cannot over-settle', () => {
        expect(codCollectError(25_001, 25_000)).toMatch(/Only ₹250 is outstanding/);
    });
    it('refuses zero/negative and unparseable input', () => {
        expect(codCollectError(0, 25_000)).not.toBeNull();
        expect(codCollectError(-100, 25_000)).not.toBeNull();
        expect(codCollectError(null, 25_000)).toMatch(/Enter an amount/);
        expect(COD_MIN_PAISA).toBe(1);
    });
});
//# sourceMappingURL=cod-collect.test.js.map