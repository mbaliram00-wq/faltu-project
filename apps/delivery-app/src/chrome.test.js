import { describe, expect, it } from 'vitest';
import { chromeCollapsed, CHROME_COLLAPSE_AT, CHROME_EXPAND_DELTA } from './chrome.js';
describe('chromeCollapsed', () => {
    it('collapses on a downward scroll past the threshold', () => {
        expect(chromeCollapsed(CHROME_COLLAPSE_AT + 1, 0, false)).toBe(true);
    });
    it('stays expanded near the top even when scrolling down', () => {
        expect(chromeCollapsed(CHROME_COLLAPSE_AT - 1, 0, false)).toBe(false);
    });
    it('restores on an upward flick, regardless of depth', () => {
        expect(chromeCollapsed(500, 500 - CHROME_EXPAND_DELTA + 1, true)).toBe(false);
    });
    it('ignores a trivial upward jitter inside the bar', () => {
        expect(chromeCollapsed(400, 402, true)).toBe(true);
    });
    it('keeps the current state on a flat scroll', () => {
        expect(chromeCollapsed(300, 300, true)).toBe(true);
        expect(chromeCollapsed(10, 10, false)).toBe(false);
    });
});
//# sourceMappingURL=chrome.test.js.map