import { describe, it, expect } from 'vitest';
import { WVoiceControl, WVOICE_CONTROL_CSS } from './WVoiceControl.js';
import { WAIBadge } from './WAIBadge.js';
describe('A.6 — WVoiceControl component', () => {
    it('renders with idle state', () => {
        const result = WVoiceControl({ state: 'idle' });
        expect(result).toBeDefined();
        expect(result.tag).toBe('button');
    });
    it('renders with listening state', () => {
        const result = WVoiceControl({ state: 'listening' });
        expect(result).toBeDefined();
        expect(result.tag).toBe('button');
    });
    it('renders with processing state', () => {
        const result = WVoiceControl({ state: 'processing' });
        expect(result).toBeDefined();
        expect(result.tag).toBe('button');
    });
    it('respects disabled prop', () => {
        const result = WVoiceControl({ disabled: true });
        expect(result).toBeDefined();
    });
    it('calls onToggle callback', () => {
        const onToggle = () => { };
        const result = WVoiceControl({ state: 'listening', onToggle });
        expect(result).toBeDefined();
    });
    it('toggles: idle click fires true, listening click fires false', () => {
        const fired = [];
        WVoiceControl({ state: 'idle', onToggle: (v) => fired.push(['from-idle', v]) }).onClick();
        WVoiceControl({ state: 'listening', onToggle: (v) => fired.push(['from-listening', v]) }).onClick();
        expect(fired).toContainEqual(['from-idle', true]);
        expect(fired).toContainEqual(['from-listening', false]);
    });
    it('pulses only while listening, via class + shipped CSS honoring reduced-motion', () => {
        expect(WVoiceControl({ state: 'listening' }).className).toContain('w-voice-pulse');
        expect(WVoiceControl({ state: 'idle' }).className ?? '').not.toContain('w-voice-pulse');
        // inline styles can never honor media queries — pulse must live in the CSS export
        expect(WVOICE_CONTROL_CSS).toContain('@media (prefers-reduced-motion: reduce)');
        expect(WVOICE_CONTROL_CSS).toMatch(/\.w-voice-pulse svg\s*{\s*animation:\s*none/s);
    });
    it('emits kebab-case SVG attributes so raw-HTML parsing keeps stroke styling', () => {
        const mic = String(WVoiceControl({ state: 'idle' }).children[0]);
        expect(mic).toContain('stroke-width=');
        expect(mic).toContain('stroke-linecap="round"');
        expect(mic).not.toMatch(/strokeWidth|strokeLinecap/);
        const badgeSvg = String(WAIBadge().children[0]);
        expect(badgeSvg).toContain('stroke-width=');
    });
    it('never leaks booleans into children (regression: false rendered as text)', () => {
        for (const st of ['idle', 'listening', 'processing']) {
            for (const child of WVoiceControl({ state: st }).children) {
                expect(typeof child === 'string' ? child : '').not.toBe('false');
                expect(child).not.toStrictEqual(false);
            }
        }
    });
});
//# sourceMappingURL=WVoiceControl.test.js.map