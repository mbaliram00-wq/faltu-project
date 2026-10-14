import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { reducedMotionQuery, prefersReducedMotion, darkModeDefault, paisa, paisaShort, captureFocus, restoreFocus, connStatus, } from './ui.js';
const media = { matches: false, listeners: [] };
beforeEach(() => {
    media.matches = false;
    media.listeners = [];
    vi.stubGlobal('window', {
        matchMedia: (q) => ({
            matches: media.matches,
            media: q,
            addEventListener: (_type, fn) => media.listeners.push(fn),
            removeEventListener: () => undefined,
        }),
    });
});
afterEach(() => {
    vi.unstubAllGlobals();
});
describe('reduced motion', () => {
    it('builds a prefers-reduced-motion media query', () => {
        expect(reducedMotionQuery()).toBe('(prefers-reduced-motion: reduce)');
    });
    it('reads the current preference', () => {
        expect(prefersReducedMotion()).toBe(false);
        media.matches = true;
        expect(prefersReducedMotion()).toBe(true);
    });
    it('fails safe when matchMedia is unavailable', () => {
        vi.unstubAllGlobals();
        expect(prefersReducedMotion()).toBe(false);
    });
});
describe('dark mode default', () => {
    it('defaults to dark on first launch', () => {
        expect(darkModeDefault({ load: () => null })).toBe('dark');
    });
    it('respects a stored user override', () => {
        expect(darkModeDefault({ load: () => 'light' })).toBe('light');
    });
});
describe('paisa', () => {
    it('formats whole rupees without decimals', () => {
        expect(paisa(10000)).toBe('₹100');
    });
    it('formats paise with decimals', () => {
        expect(paisa(1050)).toBe('₹10.50');
    });
    it('formats zero', () => {
        expect(paisa(0)).toBe('₹0');
    });
    it('formats single paise', () => {
        expect(paisa(1)).toBe('₹0.01');
    });
    it('groups large amounts Indian-style', () => {
        expect(paisa(1505500)).toBe('₹15,055');
        expect(paisa(123456789)).toBe('₹12,34,567.89');
        expect(paisa(10000000)).toBe('₹1,00,000');
    });
});
describe('paisaShort', () => {
    it('formats whole rupees', () => {
        expect(paisaShort(10000)).toBe('₹100');
    });
    it('rounds paise', () => {
        expect(paisaShort(1050)).toBe('₹11');
    });
    it('formats zero', () => {
        expect(paisaShort(0)).toBe('₹0');
    });
    it('groups large amounts Indian-style', () => {
        expect(paisaShort(1505500)).toBe('₹15,055');
        expect(paisaShort(10000000)).toBe('₹1,00,000');
    });
});
describe('focus snapshot', () => {
    let focused = [];
    let bySel = new Map();
    beforeEach(() => {
        focused = [];
        bySel = new Map();
        vi.stubGlobal('document', {
            get activeElement() {
                return focused[0] ?? null;
            },
            querySelector: (sel) => bySel.get(sel) ?? null,
        });
    });
    const el = (o) => {
        const node = {
            id: o.id ?? '',
            dataset: o.focusKey ? { focusKey: o.focusKey } : {},
            focus() { focused = [node]; },
        };
        if (o.sel) {
            node.selectionStart = o.sel[0];
            node.selectionEnd = o.sel[1];
            node.setSelectionRange = (a, b) => { node.selectionStart = a; node.selectionEnd = b; };
        }
        bySel.set(o.focusKey ? `[data-focus-key="${o.focusKey}"]` : `#${o.id}`, node);
        focused = [node];
    };
    it('returns null with no active element', () => {
        focused = [];
        expect(captureFocus()).toBeNull();
        expect(restoreFocus(null)).toBeUndefined();
    });
    it('captures a focus-key element and its caret', () => {
        el({ focusKey: 'qty-1', sel: [2, 5] });
        expect(captureFocus()).toEqual({ sel: '[data-focus-key="qty-1"]', start: 2, end: 5 });
    });
    it('falls back to #id when no focus-key', () => {
        el({ id: 'search-input' });
        expect(captureFocus()?.sel).toBe('#search-input');
    });
    it('restores focus and caret', () => {
        el({ id: 'qty', sel: [2, 5] });
        const snap = captureFocus();
        focused = [];
        restoreFocus(snap);
        expect(focused).toHaveLength(1);
        expect(focused[0]?.id).toBe('qty');
    });
});
describe('connStatus', () => {
    beforeEach(() => {
        vi.stubGlobal('navigator', { onLine: true });
        vi.stubGlobal('document', { querySelector: () => null });
    });
    it('reports offline first', () => {
        vi.stubGlobal('navigator', { onLine: false });
        expect(connStatus({ loadedAt: Date.now(), staleMs: 1000, offlineLabel: 'Offline — last loaded data' })).toEqual({
            text: 'Offline — last loaded data',
            className: 'muted conn-offline',
        });
    });
    it('is blank before the first load', () => {
        expect(connStatus({ loadedAt: null, staleMs: 1000, offlineLabel: 'x' })).toEqual({ text: '', className: 'muted' });
    });
    it('is live when fresh and stale past the threshold', () => {
        const now = Date.now();
        expect(connStatus({ loadedAt: now - 5_000, staleMs: 30_000, offlineLabel: 'x' }).text).toBe('Live — updated 5s ago');
        expect(connStatus({ loadedAt: now - 90_000, staleMs: 30_000, offlineLabel: 'x' })).toEqual({
            text: 'Stale — last updated 1m ago',
            className: 'muted conn-stale',
        });
    });
});
//# sourceMappingURL=ui.test.js.map